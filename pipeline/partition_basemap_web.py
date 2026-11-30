"""Split preserved WGS84 GeoJSON records into north/south PMTiles archives.

Each full record is copied unchanged to exactly one archive according to its
geometry-centroid latitude. Boundary-crossing geometry is never clipped by this
partition step. Both archives keep the requested vector source-layer name.

Requires Python 3, GDAL/OGR bindings and Tippecanoe on PATH (or --tippecanoe).
The input can be plain or gzip-compressed newline-delimited GeoJSON. Output must
be a new directory. Failed runs and earlier outputs are never removed.
"""
import argparse
from datetime import datetime, timezone
import gzip
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess

from osgeo import ogr

from build_basemap_web import inspect_pmtiles, sha256_file

ogr.UseExceptions()


def open_sequence(path):
    return gzip.open(path, 'rb') if path.suffix == '.gz' else path.open('rb')


def write_json(path, data):
    with path.open('x', encoding='utf-8') as stream:
        json.dump(data, stream, indent=2)
        stream.write('\n')


def identity(value, label):
    if isinstance(value, bool) or not isinstance(value, (str, int)) or value == '':
        raise ValueError(f'{label} must be a nonempty string or an integer')
    return type(value).__name__, value


def partition_records(source, output, source_layer, latitude, expected_count=None):
    paths = {side: output / f'{source_layer}_{side}.geojsonl.gz'
             for side in ('north', 'south')}
    counts = dict.fromkeys(paths, 0)
    records = {}
    property_ids = set()
    writers = {}
    try:
        for side, path in paths.items():
            writers[side] = gzip.open(path, 'xb', compresslevel=3)
        with open_sequence(source) as stream:
            for raw in stream:
                feature = json.loads(raw)
                if feature.get('type') != 'Feature':
                    raise ValueError('Every input line must be one GeoJSON Feature')
                fid = identity(feature.get('id'), 'Feature id')
                props = feature.get('properties') or {}
                propid = identity(props.get('id'), 'properties.id')
                if fid in records or propid in property_ids:
                    raise ValueError(f'Duplicate input identity: {fid!r}, {propid!r}')
                if props.get('dataset') != source_layer:
                    raise ValueError(f'{fid!r}: dataset does not match --source-layer')
                geometry = ogr.CreateGeometryFromJson(json.dumps(feature.get('geometry')))
                if geometry is None or geometry.IsEmpty():
                    raise ValueError(f'{fid!r}: empty input geometry')
                west, east, south, north = geometry.GetEnvelope()
                if not all(math.isfinite(v) for v in (west, east, south, north)) or not (
                        -180 <= west <= east <= 180 and -90 <= south <= north <= 90):
                    raise ValueError(f'{fid!r}: input must use WGS84 longitude/latitude')
                centroid_latitude = geometry.Centroid().GetY()
                side = 'north' if centroid_latitude >= latitude else 'south'
                writers[side].write(raw)
                counts[side] += 1
                records[fid] = (hashlib.sha256(raw).digest(), propid, side)
                property_ids.add(propid)
    finally:
        for stream in writers.values():
            stream.close()
    count = sum(counts.values())
    if not all(counts.values()):
        raise ValueError('Both partitions must contain records; choose another latitude')
    if expected_count is not None and count != expected_count:
        raise ValueError(f'Expected {expected_count} source records; found {count}')

    # Re-read the written records to verify exact bytes, identity and membership.
    union_fids = set()
    union_ids = set()
    partition_audit = {}
    for side, path in paths.items():
        actual = 0
        with gzip.open(path, 'rb') as stream:
            for raw in stream:
                feature = json.loads(raw)
                fid = identity(feature['id'], 'Feature id')
                propid = identity(feature['properties']['id'], 'properties.id')
                expected_hash, expected_id, expected_side = records[fid]
                if hashlib.sha256(raw).digest() != expected_hash or propid != expected_id or side != expected_side:
                    raise ValueError(f'{side}: changed source record {fid!r}')
                if fid in union_fids or propid in union_ids:
                    raise ValueError(f'{side}: record occurs more than once')
                union_fids.add(fid)
                union_ids.add(propid)
                actual += 1
        if actual != counts[side]:
            raise ValueError(f'{side}: partition count changed after writing')
        partition_audit[side] = {
            'sourceCount': actual, 'inputFile': path.name,
            'inputBytes': path.stat().st_size, 'inputSha256': sha256_file(path),
            'recordsByteIdenticalToSource': True,
        }
    if union_fids != set(records) or union_ids != property_ids:
        raise ValueError('Partition union does not match the source identity sets')
    audit = {
        'createdAt': datetime.now(timezone.utc).isoformat(),
        'sourceLayer': source_layer, 'sourceInputFile': source.name,
        'sourceInputSha256': sha256_file(source), 'sourceCount': count,
        'partitionMethod': 'WGS84 geometry-centroid latitude; full geometry retained',
        'thresholdLatitude': latitude,
        'northPredicate': f'centroidLatitude >= {latitude}',
        'southPredicate': f'centroidLatitude < {latitude}',
        'validation': {
            'disjointFeatureIds': True, 'disjointPropertyIds': True,
            'unionExactlyMatchesOriginalFeatureIds': True,
            'unionExactlyMatchesOriginalPropertyIds': True,
            'allRecordsByteIdenticalToInput': True,
        },
        'partitions': partition_audit,
    }
    return paths, audit


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', type=Path, required=True,
                        help='Preserved WGS84 GeoJSONL or GeoJSONL.GZ from build_basemap_web.py')
    parser.add_argument('--output', type=Path, required=True, help='New output directory')
    parser.add_argument('--source-layer', default='county_street_centerlines')
    parser.add_argument('--split-latitude', type=float, required=True)
    parser.add_argument('--expected-count', type=int)
    parser.add_argument('--minzoom', type=int, default=8)
    parser.add_argument('--maxzoom', type=int, default=15)
    parser.add_argument('--threads', type=int, default=4)
    parser.add_argument('--tippecanoe', default='tippecanoe', help='Executable name or path')
    parser.add_argument('--max-file-bytes', type=int, default=100 * 1024 * 1024)
    parser.add_argument('--preferred-file-bytes', type=int, default=65_000_000)
    args = parser.parse_args()
    if not args.input.is_file():
        parser.error(f'Input does not exist: {args.input}')
    if not re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.-]*', args.source_layer):
        parser.error('--source-layer must be a safe layer/file identifier')
    if not math.isfinite(args.split_latitude) or not -90 < args.split_latitude < 90:
        parser.error('--split-latitude must be between -90 and 90')
    if not 0 <= args.minzoom <= args.maxzoom <= 24:
        parser.error('Zooms must satisfy 0 <= minzoom <= maxzoom <= 24')
    if args.threads < 1 or args.max_file_bytes < 1 or args.preferred_file_bytes < 1:
        parser.error('Thread count and file-size limits must be positive')
    if args.expected_count is not None and args.expected_count < 1:
        parser.error('--expected-count must be positive')
    executable = shutil.which(args.tippecanoe)
    if executable is None:
        parser.error(f'Tippecanoe executable not found: {args.tippecanoe}')
    source = args.input.resolve()
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=False)
    paths, audit = partition_records(source, output, args.source_layer,
                                     args.split_latitude, args.expected_count)
    write_json(output / 'partition_input_validation.json', audit)
    print(f"Validated {audit['sourceCount']:,} unchanged source records", flush=True)
    archives = []
    for side, sequence in paths.items():
        archive_id = f'{args.source_layer}_{side}'
        tile = output / (archive_id + '.pmtiles')
        command = [executable, '-q', '-o', str(tile), '-l', args.source_layer,
                   '-Z' + str(args.minzoom), '-z' + str(args.maxzoom),
                   '--drop-densest-as-needed', '--extend-zooms-if-still-dropping', str(sequence)]
        with (output / (archive_id + '.build.log')).open('x', encoding='utf-8') as log:
            subprocess.run(command, check=True, stdout=log, stderr=log,
                           env=dict(os.environ, TIPPECANOE_MAX_THREADS=str(args.threads)))
        count = audit['partitions'][side]['sourceCount']
        metadata = inspect_pmtiles(tile, args.source_layer, count)
        if metadata['minzoom'] != args.minzoom or metadata['actualMaxzoom'] < args.maxzoom:
            raise ValueError(f'{tile.name}: unexpected zoom range')
        if metadata['bytes'] >= args.max_file_bytes:
            raise ValueError(f'{tile.name}: {metadata["bytes"]} bytes exceeds the exclusive file limit; '
                             'preserve this output and choose another split in a new directory')
        receipt = {
            'id': archive_id, 'archiveId': archive_id,
            'sourceLayer': args.source_layer, 'partitionOf': args.source_layer,
            'partition': side, 'sourceCount': count, 'file': tile.name,
            'inputGeojsonSequence': sequence.name, **metadata,
            'targetMaxzoom': args.maxzoom,
            'belowMaximumFileBytes': True,
            'belowPreferredFileBytes': metadata['bytes'] < args.preferred_file_bytes,
            'displayOnly': True, 'crs': 'EPSG:3857 vector tiles; WGS84 input',
            'partitionMethod': audit['partitionMethod'], 'thresholdLatitude': args.split_latitude,
        }
        write_json(output / (archive_id + '.receipt.json'), receipt)
        archives.append(receipt)
        print(f"{side}: {count:,} source records; {metadata['bytes']:,} bytes", flush=True)
    write_json(output / 'partition_build_manifest.json', {
        **audit, 'archives': archives, 'archiveCount': len(archives),
        'totalBytes': sum(row['bytes'] for row in archives),
        'validationScope': 'Input record bytes and identity union, file hashes/sizes, PMTiles v3 headers and source/count/zoom metadata. Decoded display geometry requires a separate sample check.',
    })


if __name__ == '__main__':
    main()
