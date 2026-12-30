// Internal interoperability probe. Source art is never shipped by this test.
using System;
using System.Linq;
using System.Text;
using ACadSharp;
using ACadSharp.IO;

Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
foreach (string code in new[] { "OM1-2", "OM4-2" })
{
    var source = DxfReader.Read(code + ".dxf");
    var face = source.Entities.Take(2).ToArray();
    if (face.Length != 2 || source.Entities.Count() != 20)
        throw new InvalidOperationException("Unexpected marker layout");
    // The source has explicit group 420 value zero. Set that same value
    // by RGB before writing, even if the DXF reader defaults to index 7.
    foreach (var item in face)
        item.Color = new Color(0, 0, 0);
    // No DIMENSION entities are permitted here. Bind the structural header
    // to an existing table entry instead of inheriting a dangling ISO-25.
    source.Header.CurrentDimensionStyleName = source.DimensionStyles.First().Name;
    source.Header.Version = ACadVersion.AC1018;
    DwgWriter.Write(code + ".dwg", source);
    var reopened = DwgReader.Read(code + ".dwg");
    foreach (var block in reopened.BlockRecords)
    {
        var types = block.Entities.GroupBy(e => e.GetType().Name)
            .Select(group => group.Key + "=" + group.Count());
        Console.WriteLine("DWG_DEFINITION " + code + " " + block.Name + " " + string.Join(",", types));
    }
    foreach (var e in reopened.Entities.Take(2))
        Console.WriteLine("DWG_COLOR " + code + " " + e.GetType().Name + " " + e.Color.ToString());
    DxfWriter.Write(code + "-reopen.dxf", reopened);
}
