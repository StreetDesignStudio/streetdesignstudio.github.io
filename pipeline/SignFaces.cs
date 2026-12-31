// AC1018 writer and first-pass reader. Reopen all definition spaces, including unused ones.
using System;
using System.IO;
using System.Linq;
using System.Text;
using ACadSharp;
using ACadSharp.IO;

Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
foreach (var file in File.ReadLines("jobs.txt"))
{
    var doc = DxfReader.Read(file + ".dxf");
    var colors = File.ReadAllLines(file + ".rgb");
    var items = doc.Entities.ToArray();
    if (items.Length != colors.Length) throw new InvalidDataException(file);
    for (int i = 0; i < items.Length; i++) {
        var rgb = Convert.FromHexString(colors[i]);
        items[i].Color = new Color(rgb[0], rgb[1], rgb[2]);
    }
    doc.Header.CurrentDimensionStyleName = doc.DimensionStyles.First().Name;
    doc.Header.Version = ACadVersion.AC1018;
    DwgWriter.Write(file + ".dwg", doc);
    var reopened = DwgReader.Read(file + ".dwg");
    var all = reopened.BlockRecords.SelectMany(block => block.Entities).ToArray();
    if (all.Length != items.Length || !all.Zip(items).All(p =>
        p.First.GetType() == p.Second.GetType() && p.First.Color.Equals(p.Second.Color) &&
        p.First.Layer.Name == "0")) throw new InvalidDataException(file + " changed in DWG");
    Console.WriteLine(file + " " + all.Length);
}
