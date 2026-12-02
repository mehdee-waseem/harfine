# Draws the Harfine brand: a green Nastaliq ح above a white "harfine" wordmark (with a green
# dot on the i) on black.
#   icons/icon16|32|48.png  the ح alone (text is unreadable at toolbar sizes)
#   icons/icon128.png       full lockup: ح with "harfine" below
#   icons/logo.png          512px lockup for the README, store listing and popup header
# "Urdu Typesetting" (Nastaliq) and "Bahnschrift" ship with Windows; the PNGs are committed, so
# this only needs re-running to change the design.
param(
  [string]$OutDir = (Join-Path (Split-Path -Parent $PSScriptRoot) "icons"),
  [string]$LetterFont = "Urdu Typesetting",
  [string]$WordFont = "Century Gothic",
  [int]$WordStyle = 1,   # 0 regular, 1 bold
  [string]$Black = "#0B0D0C",
  [string]$Green = "#22A04B",
  [string]$White = "#FFFFFF"
)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
New-Item -ItemType Directory -Force $OutDir | Out-Null

function Get-Brush($hex) { New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml($hex)) }

function New-TextPath([string]$text, [string]$family, [double]$em, [bool]$rtl = $false) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $fmt = [System.Drawing.StringFormat]::GenericTypographic.Clone()
  if ($rtl) { $fmt.FormatFlags = $fmt.FormatFlags -bor [System.Drawing.StringFormatFlags]::DirectionRightToLeft }
  $p.AddString($text, (New-Object System.Drawing.FontFamily $family), 0, $em, (New-Object System.Drawing.PointF 0, 0), $fmt)
  return $p
}

# Moves/scales a path so its ink box has the given height (or width) and centre.
function Set-PathBox($p, [double]$cx, [double]$cy, [double]$h, [double]$w = 0) {
  $b = $p.GetBounds()
  $s = if ($w -gt 0) { [Math]::Min($h / $b.Height, $w / $b.Width) } else { $h / $b.Height }
  $m = New-Object System.Drawing.Drawing2D.Matrix
  $m.Translate($cx, $cy); $m.Scale($s, $s); $m.Translate(-($b.X + $b.Width / 2), -($b.Y + $b.Height / 2))
  $p.Transform($m)
  return $s
}

function Add-RoundedSquare($g, [int]$size, [string]$hex) {
  $r = [Math]::Max(3, $size * 0.22); $d = $r * 2; $w = $size - 1
  $bg = New-Object System.Drawing.Drawing2D.GraphicsPath
  $bg.AddArc(0, 0, $d, $d, 180, 90); $bg.AddArc($w - $d, 0, $d, $d, 270, 90)
  $bg.AddArc($w - $d, $w - $d, $d, $d, 0, 90); $bg.AddArc(0, $w - $d, $d, $d, 90, 90)
  $bg.CloseFigure()
  $g.FillPath((Get-Brush $hex), $bg)
}

# "harfine" in white with a green dot on the i, as two paths.
function New-Wordmark([double]$em) {
  $font = New-Object System.Drawing.Font $WordFont, ([single]$em), ([System.Drawing.FontStyle]$WordStyle), ([System.Drawing.GraphicsUnit]::Pixel)
  $tmp = [System.Drawing.Graphics]::FromImage((New-Object System.Drawing.Bitmap 1, 1))
  $fmt = [System.Drawing.StringFormat]::GenericTypographic
  $fam = New-Object System.Drawing.FontFamily $WordFont

  # Letter by letter with light tracking, and extra room after the f so its hook clears the dot.
  $word = New-Object System.Drawing.Drawing2D.GraphicsPath
  $x = 0
  foreach ($ch in "harf$([char]0x0131)ne".ToCharArray()) {   # 0x0131 = dotless i
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $p.AddString([string]$ch, $fam, [int]$WordStyle, $em, (New-Object System.Drawing.PointF $x, 0), $fmt)
    if ($ch -eq [char]0x0131) { $stem = $p.GetBounds() }
    $word.AddPath($p, $false)
    $x += $tmp.MeasureString([string]$ch, $font, (New-Object System.Drawing.PointF 0, 0), $fmt).Width + $em * 0.035
    if ($ch -eq "f") { $x += $em * 0.07 }
  }
  $r = $stem.Width * 0.62
  $dot = New-Object System.Drawing.Drawing2D.GraphicsPath
  $dot.AddEllipse($stem.X + $stem.Width / 2 - $r, $stem.Y - $r * 2.6, $r * 2, $r * 2)
  return @($word, $dot)
}

# Draws ح above the wordmark inside the box (x, y, w, h).
function Draw-Lockup($g, [double]$x, [double]$y, [double]$w, [double]$h) {
  $letter = New-TextPath ([string][char]0x062D) $LetterFont 200 $true
  $wm = New-Wordmark 200
  $word = $wm[0]; $dot = $wm[1]
  # Wordmark: 74% of the width, sitting in the bottom part.
  $both = New-Object System.Drawing.Drawing2D.GraphicsPath
  $both.AddPath($word, $false); $both.AddPath($dot, $false)
  $b = $both.GetBounds()
  $s = ($w * 0.74) / $b.Width
  $wordH = $b.Height * $s
  $letterH = $h * 0.50
  $gap = $h * 0.07
  $top = $y + ($h - ($letterH + $gap + $wordH)) / 2
  Set-PathBox $letter ($x + $w / 2) ($top + $letterH / 2) $letterH | Out-Null
  $m = New-Object System.Drawing.Drawing2D.Matrix
  $m.Translate($x + $w / 2, $top + $letterH + $gap + $wordH / 2); $m.Scale($s, $s)
  $m.Translate(-($b.X + $b.Width / 2), -($b.Y + $b.Height / 2))
  $word.Transform($m); $dot.Transform($m)
  $g.FillPath((Get-Brush $Green), $letter)
  $g.FillPath((Get-Brush $White), $word)
  $g.FillPath((Get-Brush $Green), $dot)
}

function New-Canvas([int]$size) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = "AntiAlias"; $g.PixelOffsetMode = "HighQuality"
  $g.Clear([System.Drawing.Color]::Transparent)
  return @($bmp, $g)
}

# Small icons: the letter alone, thickened slightly so fine strokes survive at 16px.
foreach ($size in 16, 32, 48) {
  $bmp, $g = New-Canvas $size
  Add-RoundedSquare $g $size $Black
  $p = New-TextPath ([string][char]0x062D) $LetterFont 200 $true
  Set-PathBox $p ($size / 2) ($size / 2) ($size * 0.66) ($size * 0.66) | Out-Null
  $g.FillPath((Get-Brush $Green), $p)
  if ($size -le 32) {
    $pen = New-Object System.Drawing.Pen ([System.Drawing.ColorTranslator]::FromHtml($Green)), ([single][Math]::Max(0.8, $size * 0.045))
    $pen.LineJoin = "Round"; $g.DrawPath($pen, $p)
  }
  $bmp.Save((Join-Path $OutDir "icon$size.png"), [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()
}

# 128px store/extension-page icon and 512px logo: full lockup.
foreach ($item in @(@{ n = "icon128.png"; s = 128 }, @{ n = "logo.png"; s = 512 })) {
  $size = $item.s
  $bmp, $g = New-Canvas $size
  Add-RoundedSquare $g $size $Black
  $pad = $size * 0.12
  Draw-Lockup $g $pad $pad ($size - 2 * $pad) ($size - 2 * $pad)
  $bmp.Save((Join-Path $OutDir $item.n), [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()
}
Write-Host "Brand images written to $OutDir"
