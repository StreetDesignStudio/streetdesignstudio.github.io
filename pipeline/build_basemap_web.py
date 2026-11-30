"""Build display PMTiles from the preserved LA basemap master and matched CAD SHPs.

Inputs stay read-only. Outputs must be a new directory; geometry is generalized for
web display, and the original EPSG:2229 CAD/SHP/GPKG remain the engineering files.
Run with system Python containing GDAL, plus the official tippecanoe executable.
"""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import time

from osgeo import ogr, osr

ogr.UseExceptions()


def sha256_file(path):
    """Hash with bounded memory, including on Python versions before 3.11."""
    digest = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def inspect_pmtiles(path, source_layer, source_count):
    """Check the v3 header and the source/count metadata written by Tippecanoe."""
    path = Path(path)
    size = path.stat().st_size
    with path.open('rb') as stream:
        header = stream.read(127)
        if len(header) != 127 or header[:8] != b'PMTiles\x03' or header[99] != 1:
            raise ValueError(f'{path.name}: expected PMTiles v3 vector tiles')
        values = struct.unpack_from('<11Q', header, 8)
        for offset, length in zip(values[:8:2], values[1:8:2]):
            if offset < 127 or offset > size or length > size - offset:
                raise ValueError(f'{path.name}: archive section exceeds file bounds')
        if values[6] + values[7] != size:
            raise ValueError(f'{path.name}: incomplete or trailing tile data')
        stream.seek(values[2])
        metadata = stream.read(values[3])
        if header[97] == 2:
            metadata = gzip.decompress(metadata)
        elif header[97] != 1:
            raise ValueError(f'{path.name}: unsupported metadata compression')
    metadata = json.loads(metadata)
    vectors = metadata.get('vector_layers', [])
    stats = metadata.get('tilestats', {}).get('layers', [])
    if len(vectors) != 1 or vectors[0].get('id') != source_layer:
        raise ValueError(f'{path.name}: unexpected vector source layer')
    if len(stats) != 1 or stats[0].get('layer') != source_layer or stats[0].get('count') != source_count:
        raise ValueError(f'{path.name}: source count differs from tile statistics')
    low, high = header[100], header[101]
    if low > high or vectors[0].get('minzoom') != low or vectors[0].get('maxzoom') != high:
        raise ValueError(f'{path.name}: inconsistent zoom metadata')
    bounds = [value / 1e7 for value in struct.unpack_from('<4i', header, 102)]
    west, south, east, north = bounds
    if not (-180 <= west <= east <= 180 and -90 <= south <= north <= 90):
        raise ValueError(f'{path.name}: invalid WGS84 bounds')
    return {'minzoom': low, 'actualMaxzoom': high, 'bounds': bounds,
            'bytes': size, 'sha256': sha256_file(path)}


def specs(master, curb_shp, sidewalk_shp):
    return [
        ('curb_face', '/vsizip/' + Path(curb_shp).as_posix() + '/shapefile/curb_face.shp', None, 13, 17),
        ('back_sidewalk', '/vsizip/' + Path(sidewalk_shp).as_posix() + '/shapefile/back_sidewalk.shp', None, 14, 17),
        *[(name, str(master), name, lo, hi) for name, lo, hi in [
            ('driveway_x', 15, 17), ('driveway_sides', 15, 17),
            ('ramp_inventory', 13, 16), ('county_street_centerlines', 8, 15),
            ('pavement_areas', 11, 16), ('osm_kerbs', 13, 17),
            ('osm_transport_areas', 12, 16), ('pasadena_curb_markings', 13, 17),
            ('alley_sidewalk_areas', 14, 17),
            ('sidewalk_inventory_areas', 13, 16), ('sidewalk_compliance_parcels', 13, 16),
            ('block_areas', 11, 15), ('culver_freeway_areas', 11, 15),
            ('culver_water_areas', 9, 14), ('culver_state_park_areas', 9, 14),
            ('noaa_lidar_tile_index', 9, 13), ('noaa_dem_tile_index', 9, 13),
            ('coverage_main_grid', 8, 12),
        ]],
    ]


KEEP = {
    'cad_id', 'src_id', 'part_no', 'src_layer', 'geom_role', 'review', 'confid',
    'sym_basis', 'n_arcs', 'err_ft', 'tan_deg', 'feature_id', 'area_ratio',
    'src_code', 'src_oid', 'asset_id', 'has_ramp', 'shared_drv', 'width_ft', 'length_ft',
    'name', 'FullName', 'Type', 'Surface', 'Status', 'Jurisdiction', 'Source', 'SourceID',
    'UpdateDate', 'OBJECTID', 'CURB_COLOR', 'CURB_LENGTH', 'PARKING_TIME_LIMIT', 'CURB_ADDRESS',
    'filename', 'srs', 'url', 'grid_id', 'grid_width_ft', 'osm_id', 'osm_type', 'tags',
}


def export_geojsonseq(ds_path, layer_name, key, dest):
    ds = ogr.Open(ds_path, 0)
    if ds is None:
        raise RuntimeError('Cannot open ' + ds_path)
    layer = ds.GetLayerByName(layer_name) if layer_name else ds.GetLayer(0)
    if layer is None:
        raise ValueError(f'Missing layer {layer_name!r} in {ds_path}')
    expected = layer.GetFeatureCount()
    spatial_ref = layer.GetSpatialRef()
    if spatial_ref is None:
        raise ValueError(f'Missing source coordinate system for {key}')
    source = spatial_ref.Clone()
    source.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    target = osr.SpatialReference()
    target.ImportFromEPSG(4326)
    target.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    transform = osr.CoordinateTransformation(source, target)
    count = 0
    with gzip.open(dest, 'xt', encoding='utf-8', compresslevel=3) as output:
        for feature in layer:
            original_geometry = feature.GetGeometryRef()
            if original_geometry is None or original_geometry.IsEmpty():
                raise ValueError(f'Empty input {key}:{feature.GetFID()}')
            geometry = original_geometry.Clone()
            geometry.Transform(transform)
            props = {k: v for k, v in feature.items().items()
                     if v is not None and (k in KEEP or k.endswith('_features'))}
            source_id = props.get('cad_id') or props.get('feature_id') or props.get('src_oid') or feature.GetFID()
            # Source object IDs can repeat after combining agencies or splitting
            # multipart features. Keep each distinct geometry addressable by FID.
            props['id'] = f'la-basemap:{key}:{source_id}:{feature.GetFID()}'
            props['dataset'] = key
            output.write(json.dumps({'type': 'Feature', 'id': feature.GetFID(), 'properties': props,
                                    'geometry': json.loads(geometry.ExportToJson(['COORDINATE_PRECISION=7']))},
                                   ensure_ascii=False, separators=(',', ':')) + '\n')
            count += 1
    if count != expected:
        raise RuntimeError(f'{key}: exported {count}, expected {expected}')
    return count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--master', type=Path, required=True)
    parser.add_argument('--curb-shp', type=Path, required=True)
    parser.add_argument('--sidewalk-shp', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--tippecanoe', default='tippecanoe', help='Executable name or path')
    parser.add_argument('--threads', type=int, default=4)
    parser.add_argument('--only', help='Comma-separated source layer names')
    args = parser.parse_args()
    if args.threads < 1:
        parser.error('--threads must be positive')
    executable = shutil.which(args.tippecanoe)
    if executable is None:
        parser.error(f'Tippecanoe executable not found: {args.tippecanoe}')
    selected = {value.strip() for value in args.only.split(',')} if args.only else None
    sources = specs(args.master.resolve(), args.curb_shp.resolve(), args.sidewalk_shp.resolve())
    if selected and selected - {row[0] for row in sources}:
        parser.error('Unknown source layer(s): ' + ', '.join(sorted(selected - {row[0] for row in sources})))
    required = set()
    for key, _, _, _, _ in sources:
        if selected and key not in selected:
            continue
        required.add(args.curb_shp if key == 'curb_face' else args.sidewalk_shp if key == 'back_sidewalk' else args.master)
    for path in required:
        if not path.is_file():
            parser.error(f'Input does not exist: {path}')
    args.output.mkdir(parents=True, exist_ok=False)
    rows = []
    for key, source, layer, low, high in sources:
        if selected and key not in selected:
            continue
        started = time.monotonic()
        seq = args.output / (key + '.geojsonl.gz')
        count = export_geojsonseq(source, layer, key, seq)
        tile = args.output / (key + '.pmtiles')
        command = [executable, '-q', '-o', str(tile), '-l', key, '-Z' + str(low), '-z' + str(high),
                   '--drop-densest-as-needed', '--extend-zooms-if-still-dropping', str(seq)]
        environment = dict(os.environ, TIPPECANOE_MAX_THREADS=str(args.threads))
        subprocess.run(command, check=True, env=environment)
        tile_metadata = inspect_pmtiles(tile, key, count)
        row = {'id': key, 'sourceCount': count, 'sourceLayer': key, 'minzoom': low,
               'targetMaxzoom': high, **tile_metadata,
               'file': tile.name, 'displayOnly': True, 'crs': 'EPSG:3857 vector tiles; WGS84 input'}
        rows.append(row)
        (args.output / (key + '.receipt.json')).write_text(json.dumps(row, indent=2) + '\n')
        print(f'{key}: {count:,} source features, {tile.stat().st_size:,} tile bytes, {time.monotonic()-started:.1f}s', flush=True)
    (args.output / 'manifest.json').write_text(json.dumps({'version': 1, 'layers': rows}, indent=2) + '\n')


if __name__ == '__main__':
    main()
