# Draws the Harfine icon: the Urdu letter ح (harf) in gold on a deep ink-blue rounded square.
# Usage: scripts/make-icons.ps1 [-OutDir icons] [-Font "Urdu Typesetting"] [-Sizes 16,32,48,128]
# "Urdu Typesetting" is the Nastaliq font that ships with Windows. The PNGs are committed,
# so this only needs re-running to change the design.
param(
  [string]$OutDir = (Join-Path (Split-Path -Parent $PSScriptRoot) "icons"),
  [string]$Font = "Urdu Typesetting",
  [int[]]$Sizes = @(16, 32, 48, 128),
  [string]$Background = "#1B2550",
  [string]$Letter = "#E8B64C",
  [double]$Fill = 0.70  # how much of the icon the letter's tallest side fills
)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
New-Item -ItemType Directory -Force $OutDir | Out-Null

function Get-Color($hex) { [System.Drawing.ColorTranslator]::FromHtml($hex) }

foreach ($size in $Sizes) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = "AntiAlias"
  $g.PixelOffsetMode = "HighQuality"
  $g.Clear([System.Drawing.Color]::Transparent)

  # Rounded-square background.
  $r = [Math]::Max(3, $size * 0.22)
  $bg = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2; $w = $size - 1
  $bg.AddArc(0, 0, $d, $d, 180, 90); $bg.AddArc($w - $d, 0, $d, $d, 270, 90)
  $bg.AddArc($w - $d, $w - $d, $d, $d, 0, 90); $bg.AddArc(0, $w - $d, $d, $d, 90, 90)
  $bg.CloseFigure()
  $g.FillPath((New-Object System.Drawing.SolidBrush (Get-Color $Background)), $bg)

  # The letter as a vector path, scaled and centred on its real ink bounds.
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $fmt = New-Object System.Drawing.StringFormat
  $fmt.FormatFlags = "DirectionRightToLeft"
  $p.AddString([string][char]0x062D, (New-Object System.Drawing.FontFamily $Font), 0, 100, (New-Object System.Drawing.PointF 0, 0), $fmt)
  $b = $p.GetBounds()
  $scale = ($size * $Fill) / [Math]::Max($b.Width, $b.Height)
  $m = New-Object System.Drawing.Drawing2D.Matrix
  $m.Translate($size / 2, $size / 2)
  $m.Scale($scale, $scale)
  $m.Translate(-($b.X + $b.Width / 2), -($b.Y + $b.Height / 2))
  $p.Transform($m)
  $g.FillPath((New-Object System.Drawing.SolidBrush (Get-Color $Letter)), $p)
  # Thicken the fine Nastaliq strokes at toolbar sizes so the letter stays readable.
  if ($size -le 32) {
    $pen = New-Object System.Drawing.Pen (Get-Color $Letter), ([Math]::Max(0.8, $size * 0.045))
    $pen.LineJoin = "Round"
    $g.DrawPath($pen, $p)
  }

  $bmp.Save((Join-Path $OutDir "icon$size.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}
Write-Host "Icons written to $OutDir"
