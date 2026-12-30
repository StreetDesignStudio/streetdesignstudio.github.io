"""Compare temporary AC1018 marker files in separate decoders.

CI keeps all output temporary. A desktop handoff requires an explicit location. This does not provide native CAD proof.
"""
import base64
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from urllib.error import URLError
from urllib.request import urlopen
import zipfile

# MIT, DomCR/ACadSharp. SHA-512 from NuGet's 3.8.67 catalog record.
SOURCE = 'https://api.nuget.org/v3-flatcontainer/acadsharp/3.8.67/acadsharp.3.8.67.nupkg'
HASH = '8MguiX9D9hgQtjLtVUjYvuuF8+ax8FB1NLW1pW/vuPbx375leyiZBoxy0glfiga7M6nbxAm2oLdYS+agFTc19Q=='


def make_files(root, designs):
    from marker_review import drawing
    with urlopen(SOURCE, timeout=25) as response:
        data = response.read(4194723)
    assert len(data) == 4194722 and hashlib.sha512(data).digest() == base64.b64decode(HASH)
    with zipfile.ZipFile(io.BytesIO(data)) as package:
        (root/'ACadSharp.dll').write_bytes(package.read('lib/net8.0/ACadSharp.dll'))
    shutil.copyfile(Path(__file__).with_name('MarkerColor.cs'), root/'Program.cs')
    environment = dict(PATH=os.environ['PATH'], HOME=str(root), DOTNET_CLI_TELEMETRY_OPTOUT='1',
                       DOTNET_NOLOGO='1', DOTNET_ROLL_FORWARD='Major')
    sdk = subprocess.run(['dotnet', '--version'], cwd=root, env=environment, timeout=20,
                         capture_output=True, text=True)
    if sdk.returncode or not sdk.stdout.strip().split('.')[0].isdigit():
        return False
    major = int(sdk.stdout.strip().split('.')[0])
    if major < 8:
        return False
    print('MARKER_SDK', major)
    (root/'Probe.csproj').write_text(f"""<Project Sdk="Microsoft.NET.Sdk">
      <PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net{major}.0</TargetFramework></PropertyGroup>
      <ItemGroup><Reference Include="ACadSharp"><HintPath>ACadSharp.dll</HintPath></Reference></ItemGroup>
    </Project>""")
    (root/'NuGet.Config').write_text('<configuration><packageSources><clear /></packageSources></configuration>')
    from stripe_review import draft
    for code, design in designs.items():
        create = draft if code.startswith('OM3-') else drawing
        (root/(code+'.dxf')).write_bytes(create(*design))
    from marker_sheets import assemble
    layouts = assemble(root, designs)
    # Compile from a local pinned assembly only. No package hooks or online feeds.
    for args in [['build', '--nologo', '-v:q'], [f'bin/Debug/net{major}.0/Probe.dll']]:
        result = subprocess.run(['dotnet', *args], cwd=root, env=environment, timeout=75,
                                capture_output=True, text=True)
        print('MARKER_WRITER', result.returncode, result.stdout[:6400], result.stderr[:600])
        if result.returncode:
            return False
    return layouts


def compare(page, decode, screen, destination=None):
    from marker_handoff import face_signature, prepare
    import ezdxf
    import traceback
    from marker_review import PANELS, inspect, check_turned, compare_stripes, measure_source
    compare_stripes()
    assert measure_source(), "TxDOT publication required before comparison"
    designs = {code: design for _, _, code, *design in PANELS}
    assert len(designs) == len(PANELS) == 8
    assert len(set(map(tuple, designs.values()))) == 8
    from stripe_review import cases, check_stripes
    stripes = dict(cases())
    assert len(stripes) == len(set(stripes.values())) == 6
    designs.update(stripes)
    failures = []
    evidence = {code: [] for code in designs}
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        try:
            layouts = make_files(root, designs)
            assert layouts, 'AC1018 writer failed'
        except URLError as error:
            raise RuntimeError('AC1018 writer package unavailable') from error
        for code, design in designs.items():
            for stage in [code, code+'-saved']:
                raw = (root/(stage+'.dwg')).read_bytes()
                assert raw.startswith(b'AC1018')
                row = dict(id=stage, sha256=hashlib.sha256(raw).hexdigest())
                for engine in ['ACadSharp', 'SDS']:
                    try:
                        if engine == 'ACadSharp':
                            doc = ezdxf.readfile(root/(stage+'-reopen.dxf'))
                        else:
                            doc, _ = decode(page, raw)
                        report = screen(doc, row, compact=True)
                        evidence[code].append(dict(stage=stage, engine=engine, screen=report,
                                                   geometry=face_signature(doc)))
                        face = list(doc.modelspace())[:2]
                        colors = [[e.dxftype(), e.dxf.handle, e.dxf.color, e.dxf.get('true_color', None)] for e in face]
                        print('AC1018_SCREEN', engine, json.dumps(report), json.dumps(colors))
                        if code in stripes:
                            size = check_stripes(doc, report, *design)
                            print('AC1018_STRIPE_REVIEW', stage, engine, size, 'nativeVerified=false')
                            continue
                        size = inspect(doc, report, *design)
                        assert report[2] == 2 and not list(doc.paperspace())
                        if design[0] == 6:
                            check_turned(doc)
                            print('AC1018_ROTATED_REVIEW', stage, engine, code[:-1]+'H', row['sha256'], '12x6', '90deg')
                        if design[4] == 7:
                            assert len(colors) == 2 and all(r[-1] == 0 for r in colors), 'explicit black lost'
                        print('AC1018_GEOMETRY_REVIEW', stage, engine, size, 'nativeVerified=false')
                    except Exception as error:
                        failures.append((stage, engine))
                        print('AC1018_INSPECTION_ERROR', stage, row['sha256'], engine, type(error).__name__,
                              str(error)[:140], traceback.extract_tb(error.__traceback__)[-1].lineno)
        assert not failures, failures
        from marker_sheets import verify
        masters = verify(root, layouts, evidence, page, decode, screen)
        prepare(root, designs, evidence, destination or root/'release', masters)
