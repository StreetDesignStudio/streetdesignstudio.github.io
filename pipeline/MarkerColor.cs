// Reopen every private marker and save once more in the same format.
// This file exercises a library. No native host approval is implied.
using System;
using System.Linq;
using System.Text;
using ACadSharp;
using ACadSharp.IO;

Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
foreach (string code in new[] { "OM1-1", "OM1-2", "OM1-3", "OM4-1", "OM4-2", "OM4-3", "OM2-1V", "OM2-2V",
    "OM3-R-6", "OM3-L-6", "OM3-C-6", "OM3-R-12", "OM3-L-12", "OM3-C-12", "tx-markers", "fhwa-markers" })
{
    var source = DxfReader.Read(code + ".dxf");
    int count = code switch {
        "OM1-3" or "OM4-3" or "OM2-2V" => 2,
        "OM2-1V" => 8,
        "tx-markers" => 94,
        "fhwa-markers" => 178,
        _ when code.StartsWith("OM3-", StringComparison.Ordinal) => 14,
        _ => 20
    };
    if (source.Entities.Count() != count)
        throw new InvalidOperationException("Unexpected marker layout");
    if (code is "OM1-2" or "OM4-2")
    {
        foreach (var item in source.Entities.Take(2))
            item.Color = new Color(0, 0, 0);
    }
    if (code.StartsWith("OM3-", StringComparison.Ordinal))
    {
        foreach (var item in source.Entities.Skip(2))
            item.Color = new Color(0, 0, 0);
    }
    if (code.EndsWith("-markers", StringComparison.Ordinal))
    {
        string mask = System.IO.File.ReadAllText(code + ".colors");
        if (mask.Length != count || mask.Any(c => c != '0' && c != '1'))
            throw new InvalidOperationException("Unexpected sheet color inventory");
        int position = 0;
        foreach (var item in source.Entities)
            if (mask[position++] == '1')
                item.Color = new Color(0, 0, 0);
    }
    // This header variable must name a dimension style in the table.
    source.Header.CurrentDimensionStyleName = source.DimensionStyles.First().Name;
    source.Header.Version = ACadVersion.AC1018;
    foreach (string stage in new[] { code, code + "-saved" })
    {
        DwgWriter.Write(stage + ".dwg", source);
        source = DwgReader.Read(stage + ".dwg");
        foreach (var block in source.BlockRecords)
        {
            var types = block.Entities.GroupBy(e => e.GetType().Name)
                .Select(group => group.Key + "=" + group.Count());
            Console.WriteLine("DWG_DEFINITION " + stage + " " + block.Name + " " + string.Join(",", types));
        }
        foreach (var e in source.Entities.Take(2))
            Console.WriteLine("DWG_COLOR " + stage + " " + e.GetType().Name + " " + e.Color.ToString());
        DxfWriter.Write(stage + "-reopen.dxf", source);
    }
}
