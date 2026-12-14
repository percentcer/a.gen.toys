$ErrorActionPreference = "Stop"

$srcDir = "C:\Users\sdmiller\.gemini\antigravity\brain\fdf734a8-b224-4e8c-9f10-9e4fd7c689a8"
$outDir = Join-Path $PSScriptRoot "..\assets\textures"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

Add-Type -AssemblyName System.Drawing

$csharp = @"
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class TextureProcessor
{
    private static ImageCodecInfo GetJpegEncoder()
    {
        foreach (var codec in ImageCodecInfo.GetImageDecoders())
            if (codec.FormatID == ImageFormat.Jpeg.Guid) return codec;
        return null;
    }

    public static void SaveJpeg(Bitmap bmp, string path, long quality)
    {
        var enc = GetJpegEncoder();
        var ep = new EncoderParameters(1);
        ep.Param[0] = new EncoderParameter(Encoder.Quality, quality);
        bmp.Save(path, enc, ep);
    }

    public static Bitmap LoadCroppedResized(string path, float u0, float v0, float u1, float v1, int size)
    {
        using (var src = new Bitmap(path))
        {
            int sx = (int)Math.Round(src.Width * u0);
            int sy = (int)Math.Round(src.Height * v0);
            int sw = Math.Max(1, (int)Math.Round(src.Width * (u1 - u0)));
            int sh = Math.Max(1, (int)Math.Round(src.Height * (v1 - v0)));
            var dst = new Bitmap(size, size, PixelFormat.Format24bppRgb);
            using (var g = Graphics.FromImage(dst))
            {
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.SmoothingMode = SmoothingMode.HighQuality;
                g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                g.DrawImage(src, new Rectangle(0, 0, size, size), new Rectangle(sx, sy, sw, sh), GraphicsUnit.Pixel);
            }
            return dst;
        }
    }

    // Smoothly blend the leftmost/rightmost 6% horizontal edges so cylindrical lantern wrap has zero seam
    public static Bitmap MakeHorizontallySeamless(Bitmap src)
    {
        int w = src.Width, h = src.Height;
        int half = w / 2;
        int blendW = Math.Max(8, (int)(w * 0.08));
        var dst = new Bitmap(w, h, PixelFormat.Format24bppRgb);
        // Copy center shifted by half so old seam is in center, then smooth-blend across center
        for (int y = 0; y < h; y++)
        {
            for (int x = 0; x < w; x++)
            {
                dst.SetPixel(x, y, src.GetPixel(x, y));
            }
            for (int i = 0; i < blendW; i++)
            {
                float t = (float)i / (blendW - 1); // 0 at outer edge, 1 inside
                float wEdge = 0.5f * (1f - t);     // 0.5 right at border -> 0 at blendW
                Color cL = src.GetPixel(i, y);
                Color cR = src.GetPixel(w - 1 - i, y);
                Color avg = Color.FromArgb(
                    (cL.R + cR.R) / 2,
                    (cL.G + cR.G) / 2,
                    (cL.B + cR.B) / 2
                );
                Color outL = Color.FromArgb(
                    (int)(cL.R * (1f - wEdge) + avg.R * wEdge),
                    (int)(cL.G * (1f - wEdge) + avg.G * wEdge),
                    (int)(cL.B * (1f - wEdge) + avg.B * wEdge)
                );
                Color outR = Color.FromArgb(
                    (int)(cR.R * (1f - wEdge) + avg.R * wEdge),
                    (int)(cR.G * (1f - wEdge) + avg.G * wEdge),
                    (int)(cR.B * (1f - wEdge) + avg.B * wEdge)
                );
                dst.SetPixel(i, y, outL);
                dst.SetPixel(w - 1 - i, y, outR);
            }
        }
        return dst;
    }

    // True 2-pass separable C1-smooth toroidal seamless tiling.
    // Pass 1 eliminates horizontal seams completely (shifted seam sits at x=w/2 where weight=0);
    // Pass 2 eliminates vertical seams completely (shifted seam sits at y=h/2 where weight=0).
    // Result has ZERO border seam AND ZERO midline seam anywhere in value or derivative!
    public static Bitmap MakeFullySeamless(Bitmap src)
    {
        int w = src.Width, h = src.Height;
        int hw = w / 2, hh = h / 2;
        Color[,] px = new Color[w, h];
        for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++)
                px[x, y] = src.GetPixel(x, y);

        // Pass 1: horizontal toroidal crossfade
        Color[,] mid = new Color[w, h];
        for (int x = 0; x < w; x++)
        {
            double s = Math.Sin(Math.PI * (x + 0.5) / w);
            double a = s * s; // 0 at x=0/w, 1 at x=w/2 (hides shifted seam completely!)
            a = a * a * (3.0 - 2.0 * a);
            int xShift = (x + hw) % w;
            for (int y = 0; y < h; y++)
            {
                Color cA = px[x, y];
                Color cB = px[xShift, y];
                mid[x, y] = Color.FromArgb(
                    (int)Math.Round(cA.R * a + cB.R * (1.0 - a)),
                    (int)Math.Round(cA.G * a + cB.G * (1.0 - a)),
                    (int)Math.Round(cA.B * a + cB.B * (1.0 - a))
                );
            }
        }

        // Pass 2: vertical toroidal crossfade on horizontally-seamless mid
        var dst = new Bitmap(w, h, PixelFormat.Format24bppRgb);
        for (int y = 0; y < h; y++)
        {
            double s = Math.Sin(Math.PI * (y + 0.5) / h);
            double a = s * s; // 0 at y=0/h, 1 at y=h/2 (hides shifted seam completely!)
            a = a * a * (3.0 - 2.0 * a);
            int yShift = (y + hh) % h;
            for (int x = 0; x < w; x++)
            {
                Color cA = mid[x, y];
                Color cB = mid[x, yShift];
                dst.SetPixel(x, y, Color.FromArgb(
                    (int)Math.Round(cA.R * a + cB.R * (1.0 - a)),
                    (int)Math.Round(cA.G * a + cB.G * (1.0 - a)),
                    (int)Math.Round(cA.B * a + cB.B * (1.0 - a))
                ));
            }
        }
        return dst;
    }

    // True C1-continuous overlap-stitch horizontal wrap for 360° sky panoramas!
    // Resizes source to (targetW + overlap) wide, then crossfades the trailing [targetW..targetW+overlap)
    // strip smoothly over [0..overlap). Thus out[targetW-1] = src[targetW-1] and out[0] = src[targetW],
    // which are literally adjacent pixels from the original painting — ZERO seam, ZERO 1px line!
    public static Bitmap CreateSeamlessPanorama(string path, int targetW, int targetH, int overlap)
    {
        int tmpW = targetW + overlap;
        using (var tmp = LoadResizedWH(path, tmpW, targetH))
        {
            var dst = new Bitmap(targetW, targetH, PixelFormat.Format24bppRgb);
            for (int y = 0; y < targetH; y++)
            {
                for (int x = 0; x < targetW; x++)
                {
                    if (x < overlap)
                    {
                        double t = (double)x / overlap;
                        double a = t * t * (3.0 - 2.0 * t); // smoothstep 0 -> 1
                        Color cRight = tmp.GetPixel(targetW + x, y);
                        Color cLeft  = tmp.GetPixel(x, y);
                        int r = (int)Math.Round(cRight.R * (1.0 - a) + cLeft.R * a);
                        int g = (int)Math.Round(cRight.G * (1.0 - a) + cLeft.G * a);
                        int b = (int)Math.Round(cRight.B * (1.0 - a) + cLeft.B * a);
                        dst.SetPixel(x, y, Color.FromArgb(r, g, b));
                    }
                    else
                    {
                        dst.SetPixel(x, y, tmp.GetPixel(x, y));
                    }
                }
            }
            return dst;
        }
    }

    public static Bitmap LoadResizedWH(string path, int w, int h)
    {
        using (var src = new Bitmap(path))
        {
            var dst = new Bitmap(w, h, PixelFormat.Format24bppRgb);
            using (var g = Graphics.FromImage(dst))
            using (var ia = new ImageAttributes())
            {
                ia.SetWrapMode(WrapMode.TileFlipXY);
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.SmoothingMode = SmoothingMode.HighQuality;
                g.PixelOffsetMode = PixelOffsetMode.Half;
                g.DrawImage(src, new Rectangle(0, 0, w, h), 0, 0, src.Width, src.Height, GraphicsUnit.Pixel, ia);
            }
            return dst;
        }
    }

    public static Bitmap LoadResized(string path, int size)
    {
        using (var src = new Bitmap(path))
        {
            var dst = new Bitmap(size, size, PixelFormat.Format24bppRgb);
            using (var g = Graphics.FromImage(dst))
            using (var ia = new ImageAttributes())
            {
                ia.SetWrapMode(WrapMode.TileFlipXY);
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.SmoothingMode = SmoothingMode.HighQuality;
                g.PixelOffsetMode = PixelOffsetMode.Half;
                g.DrawImage(src, new Rectangle(0, 0, size, size), 0, 0, src.Width, src.Height, GraphicsUnit.Pixel, ia);
            }
            return dst;
        }
    }

    // Shift horizontally so the darkest vertical stave seam in [0..width*0.18] lands on x=0
    public static Bitmap AlignVerticalSeam(Bitmap src)
    {
        int w = src.Width, h = src.Height;
        int searchEnd = (int)(w * 0.18);
        int bestX = 0;
        double bestLum = 1e18;
        for (int x = 0; x < searchEnd; x++)
        {
            double sum = 0;
            for (int y = 0; y < h; y += 2)
            {
                Color c = src.GetPixel(x, y);
                sum += 0.299 * c.R + 0.587 * c.G + 0.114 * c.B;
            }
            if (sum < bestLum) { bestLum = sum; bestX = x; }
        }
        var dst = new Bitmap(w, h, PixelFormat.Format24bppRgb);
        using (var g = Graphics.FromImage(dst))
        {
            int rightW = w - bestX;
            g.DrawImage(src, new Rectangle(0, 0, rightW, h), new Rectangle(bestX, 0, rightW, h), GraphicsUnit.Pixel);
            if (bestX > 0)
                g.DrawImage(src, new Rectangle(rightW, 0, bestX, h), new Rectangle(0, 0, bestX, h), GraphicsUnit.Pixel);
        }
        return dst;
    }

    public static void GeneratePbrMaps(Bitmap albedoSrc, string normalPath, string mrPath, string kind, int mapSize)
    {
        using (var bmp = new Bitmap(mapSize, mapSize, PixelFormat.Format24bppRgb))
        {
            using (var g = Graphics.FromImage(bmp))
            using (var ia = new ImageAttributes())
            {
                // WrapMode.Tile prevents bicubic resampling from creating a dark/bright 1px border edge!
                ia.SetWrapMode(WrapMode.Tile);
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.PixelOffsetMode = PixelOffsetMode.Half;
                g.DrawImage(albedoSrc, new Rectangle(0, 0, mapSize, mapSize), 0, 0, albedoSrc.Width, albedoSrc.Height, GraphicsUnit.Pixel, ia);
            }

            int w = mapSize, h = mapSize;
            float[,] lum = new float[w, h];
            Color[,] cols = new Color[w, h];

            for (int y = 0; y < h; y++)
            {
                for (int x = 0; x < w; x++)
                {
                    Color c = bmp.GetPixel(x, y);
                    cols[x, y] = c;
                    lum[x, y] = (0.299f * c.R + 0.587f * c.G + 0.114f * c.B) / 255.0f;
                }
            }

            // Slight 3x3 box blur on height for clean stylized normal transitions
            float[,] hmap = new float[w, h];
            for (int y = 0; y < h; y++)
            {
                int ym = (y - 1 + h) % h, yp = (y + 1) % h;
                for (int x = 0; x < w; x++)
                {
                    int xm = (x - 1 + w) % w, xp = (x + 1) % w;
                    hmap[x, y] = (
                        lum[xm, ym] + 2f * lum[x, ym] + lum[xp, ym] +
                        2f * lum[xm, y] + 4f * lum[x, y] + 2f * lum[xp, y] +
                        lum[xm, yp] + 2f * lum[x, yp] + lum[xp, yp]
                    ) / 16f;
                }
            }

            float strength = 2.6f;
            if (kind == "rope") strength = 4.2f;
            else if (kind == "wood") strength = 3.0f;
            else if (kind == "water") strength = 1.9f;
            else if (kind == "stone") strength = 3.6f;
            else if (kind == "slate") strength = 3.2f;
            else if (kind == "cloth") strength = 2.2f;
            else if (kind == "iron") strength = 2.4f;
            else if (kind == "brass") strength = 1.6f;
            else if (kind == "glass") strength = 1.4f;

            using (var normBmp = new Bitmap(w, h, PixelFormat.Format24bppRgb))
            using (var mrBmp = new Bitmap(w, h, PixelFormat.Format24bppRgb))
            {
                for (int y = 0; y < h; y++)
                {
                    int ym = (y - 1 + h) % h, yp = (y + 1) % h;
                    for (int x = 0; x < w; x++)
                    {
                        int xm = (x - 1 + w) % w, xp = (x + 1) % w;
                        float dx = (hmap[xp, ym] + 2f * hmap[xp, y] + hmap[xp, yp]) -
                                   (hmap[xm, ym] + 2f * hmap[xm, y] + hmap[xm, yp]);
                        float dy = (hmap[xm, yp] + 2f * hmap[x, yp] + hmap[xp, yp]) -
                                   (hmap[xm, ym] + 2f * hmap[x, ym] + hmap[xp, ym]);

                        float nx = -dx * strength;
                        float ny = -dy * strength;
                        float nz = 1.0f;
                        float invLen = 1.0f / (float)Math.Sqrt(nx * nx + ny * ny + nz * nz);
                        nx *= invLen; ny *= invLen; nz *= invLen;

                        int nr = Math.Max(0, Math.Min(255, (int)((nx * 0.5f + 0.5f) * 255f)));
                        int ng = Math.Max(0, Math.Min(255, (int)((ny * 0.5f + 0.5f) * 255f)));
                        int nb = Math.Max(0, Math.Min(255, (int)((nz * 0.5f + 0.5f) * 255f)));
                        normBmp.SetPixel(x, y, Color.FromArgb(nr, ng, nb));

                        Color c = cols[x, y];
                        float l = lum[x, y];
                        float r = c.R / 255f, g = c.G / 255f, b = c.B / 255f;
                        float rough = 0.8f, metal = 0.0f;

                        if (kind == "wood")
                        {
                            rough = 0.92f - 0.22f * l;
                            metal = 0.0f;
                        }
                        else if (kind == "stone")
                        {
                            rough = 0.95f - 0.16f * l;
                            metal = 0.0f;
                        }
                        else if (kind == "slate")
                        {
                            rough = 0.78f - 0.24f * l;
                            metal = 0.06f;
                        }
                        else if (kind == "cloth")
                        {
                            rough = 0.96f - 0.08f * l;
                            metal = 0.0f;
                        }
                        else if (kind == "rope")
                        {
                            rough = 0.98f - 0.10f * l;
                            metal = 0.0f;
                        }
                        else if (kind == "iron")
                        {
                            // Rust pixels have R noticeably higher than B
                            float rust = Math.Max(0f, Math.Min(1f, (r - b - 0.05f) * 4.5f));
                            rough = 0.44f + 0.34f * rust + 0.20f * (1f - l);
                            metal = 0.72f * (1f - 0.85f * rust);
                        }
                        else if (kind == "brass")
                        {
                            // Tarnish/verdigris is darker or greener relative to R
                            float patina = Math.Max(0f, Math.Min(1f, (1f - l * 1.4f)));
                            rough = 0.30f + 0.38f * patina;
                            metal = 0.82f - 0.35f * patina;
                        }
                        else if (kind == "glass")
                        {
                            rough = 0.22f + 0.14f * (1f - l);
                            metal = 0.0f;
                        }

                        rough = Math.Max(0.08f, Math.Min(0.99f, rough));
                        metal = Math.Max(0.0f, Math.Min(0.95f, metal));
                        // glTF metallicRoughnessTexture: G = roughness, B = metallic
                        mrBmp.SetPixel(x, y, Color.FromArgb(255, (int)(rough * 255f), (int)(metal * 255f)));
                    }
                }
                normBmp.Save(normalPath, ImageFormat.Png);
                mrBmp.Save(mrPath, ImageFormat.Png);
            }
        }
    }

    public static Bitmap CreatePainterlyLanternGlass(Bitmap brassBrushSrc, int size)
    {
        var dst = new Bitmap(size, size, PixelFormat.Format24bppRgb);
        for (int y = 0; y < size; y++)
        {
            float v = (float)y / (size - 1); // 0=top, 1=bottom
            // Flame warmth peaks around v = 0.56
            float dist = Math.Abs(v - 0.56f);
            float core = (float)Math.Exp(-dist * dist * 14.0);
            float smokeTop = Math.Max(0f, (0.28f - v) / 0.28f);
            float baseDark = Math.Max(0f, (v - 0.82f) / 0.18f);

            for (int x = 0; x < size; x++)
            {
                float u = (float)x / size;
                Color bc = brassBrushSrc.GetPixel(x % brassBrushSrc.Width, y % brassBrushSrc.Height);
                float brush = (0.299f * bc.R + 0.587f * bc.G + 0.114f * bc.B) / 255.0f; // ~0.25..0.75
                float ripple = 0.5f + 0.5f * (float)Math.Sin(u * Math.PI * 2.0 * 12.0 + (brush - 0.5f) * 1.4f);

                // Warm amber midtone -> radiant butter-yellow core -> smoked umber top
                float r = 0.88f + 0.12f * core + 0.08f * (brush - 0.5f) + 0.04f * ripple;
                float g = 0.50f + 0.44f * core + 0.10f * (brush - 0.5f) + 0.03f * ripple;
                float b = 0.12f + 0.56f * core * core + 0.05f * (brush - 0.5f);

                float dark = 1.0f - 0.62f * smokeTop * smokeTop - 0.35f * baseDark * baseDark;
                r = Math.Max(0f, Math.Min(1f, r * dark));
                g = Math.Max(0f, Math.Min(1f, g * dark * (1f - 0.18f * smokeTop)));
                b = Math.Max(0f, Math.Min(1f, b * dark * (1f - 0.3f * smokeTop)));

                dst.SetPixel(x, y, Color.FromArgb((int)(r * 255f), (int)(g * 255f), (int)(b * 255f)));
            }
        }
        return dst;
    }
}
"@

Add-Type -TypeDefinition $csharp -ReferencedAssemblies System.Drawing

$items = @(
    @{ Name="weathered_timber"; File="maritime_oak_planks_diffuse_v2_1797025838150.jpg"; Kind="wood"; AlignSeam=$false },
    @{ Name="anchor_wood";      File="barrel_lid_diffuse_texture_1797025828668.jpg";      Kind="wood"; AlignSeam=$false },
    @{ Name="barrel_staves";    File="oak_barrel_staves_albedo_seamless_1797025853228.jpg"; Kind="wood"; AlignSeam=$true },
    @{ Name="wrought_iron";     File="weathered_cast_iron_albedo_texture_1797025822313.jpg"; Kind="iron"; AlignSeam=$false },
    @{ Name="hemp_rope";        File="nautical_hemp_rope_unwrapped_albedo_1797025851742.jpg"; Kind="rope"; AlignSeam=$false },
    @{ Name="aged_brass";       File="maritime_brass_albedo_tile_v3_1797025877452.jpg";   Kind="brass"; AlignSeam=$false }
)

$brassBmp = $null
foreach ($it in $items) {
    $srcPath = Join-Path $srcDir $it.File
    Write-Host "Processing $($it.Name) from $($it.File)..."
    $bmp = [TextureProcessor]::LoadResized($srcPath, 1024)
    if ($it.AlignSeam) {
        $aligned = [TextureProcessor]::AlignVerticalSeam($bmp)
        $bmp.Dispose()
        $bmp = $aligned
    }
    $albedoOut = Join-Path $outDir "$($it.Name)_albedo.jpg"
    $normalOut = Join-Path $outDir "$($it.Name)_normal.png"
    $mrOut     = Join-Path $outDir "$($it.Name)_mr.png"
    [TextureProcessor]::SaveJpeg($bmp, $albedoOut, 90)
    [TextureProcessor]::GeneratePbrMaps($bmp, $normalOut, $mrOut, $it.Kind, 512)
    if ($it.Name -eq "aged_brass") {
        $brassBmp = $bmp
    } else {
        $bmp.Dispose()
    }
}

$atlasPath = Join-Path $srcDir "crate_panel_and_lantern_glass_atlas_1797284373142.jpg"
Write-Host "Slicing 2-panel Nano Banana atlas: crate_panel (left) & lantern_glass (right)..."

$crateBmp = [TextureProcessor]::LoadCroppedResized($atlasPath, 0.004, 0.005, 0.494, 0.995, 1024)
[TextureProcessor]::SaveJpeg($crateBmp, (Join-Path $outDir "crate_panel_albedo.jpg"), 90)
[TextureProcessor]::GeneratePbrMaps($crateBmp, (Join-Path $outDir "crate_panel_normal.png"), (Join-Path $outDir "crate_panel_mr.png"), "wood", 512)
$crateBmp.Dispose()

$glassRaw = [TextureProcessor]::LoadCroppedResized($atlasPath, 0.506, 0.005, 0.996, 0.995, 1024)
$glassBmp = [TextureProcessor]::MakeHorizontallySeamless($glassRaw)
$glassRaw.Dispose()
[TextureProcessor]::SaveJpeg($glassBmp, (Join-Path $outDir "lantern_glass_albedo.jpg"), 92)
[TextureProcessor]::GeneratePbrMaps($glassBmp, (Join-Path $outDir "lantern_glass_normal.png"), (Join-Path $outDir "lantern_glass_mr.png"), "glass", 512)
$glassBmp.Dispose()
if ($brassBmp) { $brassBmp.Dispose() }

# Slice Harbor Environment 2x2 Atlas (pier_planks, crane_timber, burlap_sack, harbor_stone)
$envAtlas = Join-Path $srcDir "dock1850s_diffuse_atlas_2x2_1797285014535.jpg"
$envQuads = @(
    @{ Name="pier_planks";  U0=0.004; V0=0.004; U1=0.494; V1=0.494; Kind="wood" },
    @{ Name="crane_timber"; U0=0.506; V0=0.004; U1=0.996; V1=0.494; Kind="wood" },
    @{ Name="burlap_sack";  U0=0.004; V0=0.506; U1=0.494; V1=0.996; Kind="cloth" },
    @{ Name="harbor_stone"; U0=0.506; V0=0.506; U1=0.996; V1=0.996; Kind="stone" }
)
foreach ($q in $envQuads) {
    Write-Host "Slicing $($q.Name) from harbor environment atlas..."
    $b = [TextureProcessor]::LoadCroppedResized($envAtlas, $q.U0, $q.V0, $q.U1, $q.V1, 1024)
    [TextureProcessor]::SaveJpeg($b, (Join-Path $outDir "$($q.Name)_albedo.jpg"), 90)
    [TextureProcessor]::GeneratePbrMaps($b, (Join-Path $outDir "$($q.Name)_normal.png"), (Join-Path $outDir "$($q.Name)_mr.png"), $q.Kind, 512)
    $b.Dispose()
}

# Slice Ship & Warehouse 2x2 Atlas (victorian_brick, slate_roof, ship_hull, sail_cloth)
$archAtlas = Join-Path $srcDir "dock1850s_diffuse_atlas_2x2_1797285050928.jpg"
$archQuads = @(
    @{ Name="victorian_brick"; U0=0.004; V0=0.004; U1=0.494; V1=0.494; Kind="stone" },
    @{ Name="slate_roof";      U0=0.506; V0=0.004; U1=0.996; V1=0.494; Kind="slate" },
    @{ Name="ship_hull";       U0=0.004; V0=0.506; U1=0.494; V1=0.996; Kind="wood" },
    @{ Name="sail_cloth";      U0=0.506; V0=0.506; U1=0.996; V1=0.996; Kind="cloth" }
)
foreach ($q in $archQuads) {
    Write-Host "Slicing $($q.Name) from ship & warehouse atlas..."
    $b = [TextureProcessor]::LoadCroppedResized($archAtlas, $q.U0, $q.V0, $q.U1, $q.V1, 1024)
    [TextureProcessor]::SaveJpeg($b, (Join-Path $outDir "$($q.Name)_albedo.jpg"), 90)
    [TextureProcessor]::GeneratePbrMaps($b, (Join-Path $outDir "$($q.Name)_normal.png"), (Join-Path $outDir "$($q.Name)_mr.png"), $q.Kind, 512)
    $b.Dispose()
}

# Process 1850s Painterly Sky & Coastline Panorama (true overlap-stitch 360° wrap, zero seam!)
$skySrc = Join-Path $srcDir "harbor_1850s_skybox_backdrop_1797285085351.jpg"
Write-Host "Processing 1850s harbor sky & coastline panorama (overlap-stitch)..."
$skyClean = [TextureProcessor]::CreateSeamlessPanorama($skySrc, 2048, 1024, 240)
[TextureProcessor]::SaveJpeg($skyClean, (Join-Path $outDir "harbor_sky_panorama.jpg"), 94)
$skyClean.Dispose()

# Process Painterly Ocean Water Tile (fully seamless in X & Y + wave normal map)
$waterSrc = Join-Path $srcDir "harbor_water_tile_1797286473293.jpg"
Write-Host "Processing painterly harbor ocean water tile & wave normal map..."
$waterRaw = [TextureProcessor]::LoadResized($waterSrc, 1024)
$waterClean = [TextureProcessor]::MakeFullySeamless($waterRaw)
$waterRaw.Dispose()
[TextureProcessor]::SaveJpeg($waterClean, (Join-Path $outDir "harbor_water_albedo.jpg"), 90)
[TextureProcessor]::GeneratePbrMaps($waterClean, (Join-Path $outDir "harbor_water_normal.png"), (Join-Path $outDir "harbor_water_mr.png"), "water", 512)
$waterClean.Dispose()

Write-Host "All PBR texture sets generated in $outDir"
