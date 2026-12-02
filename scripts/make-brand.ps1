# Draws the Harfine brand: a green Nastaliq ح above a custom monoline "harfine" wordmark in white
# (with a green dot on the i), on black.
#   icons/icon16|32|48.png  the ح alone (text is unreadable at toolbar sizes)
#   icons/icon128.png       full lockup: ح with "harfine" below
#   icons/logo.png          512px lockup for the README and store listing
#   icons/wordmark-white|black.png  "harfine" alone, transparent, for the popup header
# The lettering is drawn from lines and circles (no font needed). The ح uses "Urdu Typesetting",
# the Nastaliq font that ships with Windows. The PNGs are committed, so this only needs
# re-running to change the design.
param(
  [string]$OutDir = (Join-Path (Split-Path -Parent $PSScriptRoot) "icons"),
  [string]$LetterFont = "Urdu Typesetting",
  [double]$Stroke = 0.16,   # stroke weight as a share of the x-height (0.12 light, 0.21 bold)
  [string]$Black = "#0B0D0C",
  [string]$Green = "#22A04B",
  [string]$White = "#FFFFFF"
)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
New-Item -ItemType Directory -Force $OutDir | Out-Null

function Get-Color($hex) { [System.Drawing.ColorTranslator]::FromHtml($hex) }
function Get-Brush($hex) { New-Object System.Drawing.SolidBrush (Get-Color $hex) }

# ---------- Wordmark geometry (units: x-height = 1, baseline at y = 0, y grows downwards) ----------
$X = 1.0                    # x-height
$ASC = 1.42                 # ascender height (h, f, i-dot)
$w = $Stroke                # stroke width
$hw = $w / 2
$r = ($X - $w) / 2          # radius of round letters, so their outer edge spans exactly 1
$GAP = 0.24                 # space between letters

# Each letter: width and a list of strokes (line x1 y1 x2 y2 | arc cx cy r start sweep).
function L($x1, $y1, $x2, $y2) { , @("L", $x1, $y1, $x2, $y2) }
function A($cx, $cy, $rad, $start, $sweep) { , @("A", $cx, $cy, $rad, $start, $sweep) }
$mid = - $X / 2             # centre line of round shapes
$glyphs = [ordered]@{
  h = @{ w = 1.0;  s = @((L $hw (-$ASC + $hw) $hw (-$hw)), (A ($hw + $r) $mid $r 180 180), (L (1 - $hw) $mid (1 - $hw) (-$hw))) }
  a = @{ w = 1.0;  s = @((A 0.5 $mid $r 0 360), (L (1 - $hw) (-$X + $hw) (1 - $hw) (-$hw))) }
  r = @{ w = 0.68; s = @((L $hw (-$X + $hw) $hw (-$hw)), (A ($hw + $r) $mid $r 180 105)) }
  f = @{ w = 0.62; s = @((L ($hw + 0.06) (-$hw) ($hw + 0.06) (-$ASC + 0.36)), (A ($hw + 0.06 + 0.3) (-$ASC + 0.36) 0.3 180 120), (L 0 (-$X + $hw) 0.56 (-$X + $hw))) }
  i = @{ w = $w;   s = @(, (L $hw (-$X + $hw) $hw (-$hw))); dot = @($hw, (-$ASC + $hw + 0.04)) }
  n = @{ w = 1.0;  s = @((L $hw (-$X + $hw) $hw (-$hw)), (A ($hw + $r) $mid $r 180 180), (L (1 - $hw) $mid (1 - $hw) (-$hw))) }
  e = @{ w = 1.0;  s = @((L ($hw + 0.02) $mid (1 - $hw) $mid), (A 0.5 $mid $r 0 -312)) }
}
$WORD = "harfine"
$wordWidth = (($WORD.ToCharArray() | ForEach-Object { $glyphs["$_"].w }) | Measure-Object -Sum).Sum + $GAP * ($WORD.Length - 1)

# Draws the wordmark centred at (cx, cy) with the given total width.
function Draw-Wordmark($g, [double]$cx, [double]$cy, [double]$width, [string]$color = $White) {
  $s = $width / $wordWidth
  $state = $g.Save()
  $g.TranslateTransform([single]($cx - $width / 2), [single]($cy + $ASC * $s / 2))
  $g.ScaleTransform([single]$s, [single]$s)
  $pen = New-Object System.Drawing.Pen (Get-Color $color), ([single]$w)
  $pen.StartCap = "Round"; $pen.EndCap = "Round"; $pen.LineJoin = "Round"
  $x = 0.0
  foreach ($ch in $WORD.ToCharArray()) {
    $gl = $glyphs["$ch"]
    foreach ($st in $gl.s) {
      if ($st[0] -eq "L") { $g.DrawLine($pen, [single]($x + $st[1]), [single]$st[2], [single]($x + $st[3]), [single]$st[4]) }
      else {
        $rad = $st[3]
        $g.DrawArc($pen, [single]($x + $st[1] - $rad), [single]($st[2] - $rad), [single](2 * $rad), [single](2 * $rad), [single]$st[4], [single]$st[5])
      }
    }
    if ($gl.dot) {
      $dr = $w * 0.62
      $g.FillEllipse((Get-Brush $Green), [single]($x + $gl.dot[0] - $dr), [single]($gl.dot[1] - $dr), [single](2 * $dr), [single](2 * $dr))
    }
    $x += $gl.w + $GAP
  }
  $g.Restore($state)
  return $ASC * $s   # drawn height
}

# ---------- The letter ح ----------
function New-HaPath([double]$cx, [double]$cy, [double]$h) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $fmt = [System.Drawing.StringFormat]::GenericTypographic.Clone()
  $fmt.FormatFlags = $fmt.FormatFlags -bor [System.Drawing.StringFormatFlags]::DirectionRightToLeft
  $p.AddString([string][char]0x062D, (New-Object System.Drawing.FontFamily $LetterFont), 0, 200, (New-Object System.Drawing.PointF 0, 0), $fmt)
  $b = $p.GetBounds()
  $sc = $h / [Math]::Max($b.Width, $b.Height)
  $m = New-Object System.Drawing.Drawing2D.Matrix
  $m.Translate($cx, $cy); $m.Scale($sc, $sc); $m.Translate(-($b.X + $b.Width / 2), -($b.Y + $b.Height / 2))
  $p.Transform($m)
  return $p
}

function Add-RoundedSquare($g, [int]$size, [string]$hex) {
  $rr = [Math]::Max(3, $size * 0.22); $d = $rr * 2; $e = $size - 1
  $bg = New-Object System.Drawing.Drawing2D.GraphicsPath
  $bg.AddArc(0, 0, $d, $d, 180, 90); $bg.AddArc($e - $d, 0, $d, $d, 270, 90)
  $bg.AddArc($e - $d, $e - $d, $d, $d, 0, 90); $bg.AddArc(0, $e - $d, $d, $d, 90, 90)
  $bg.CloseFigure()
  $g.FillPath((Get-Brush $hex), $bg)
}

function New-Canvas([int]$wd, [int]$ht) {
  $bmp = New-Object System.Drawing.Bitmap $wd, $ht
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = "AntiAlias"; $g.PixelOffsetMode = "HighQuality"
  $g.Clear([System.Drawing.Color]::Transparent)
  return @($bmp, $g)
}

# Small icons: the letter alone, thickened slightly so fine strokes survive at 16px.
foreach ($size in 16, 32, 48) {
  $bmp, $g = New-Canvas $size $size
  Add-RoundedSquare $g $size $Black
  $p = New-HaPath ($size / 2) ($size / 2) ($size * 0.66)
  $g.FillPath((Get-Brush $Green), $p)
  if ($size -le 32) {
    $pen = New-Object System.Drawing.Pen (Get-Color $Green), ([single][Math]::Max(0.8, $size * 0.045))
    $pen.LineJoin = "Round"; $g.DrawPath($pen, $p)
  }
  $bmp.Save((Join-Path $OutDir "icon$size.png"), [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()
}

# Lockup: ح on top, "harfine" below, centred as a group.
foreach ($item in @(@{ n = "icon128.png"; s = 128 }, @{ n = "logo.png"; s = 512 })) {
  $size = $item.s
  $bmp, $g = New-Canvas $size $size
  Add-RoundedSquare $g $size $Black
  $wordW = $size * 0.70
  $wordH = $ASC * $wordW / $wordWidth
  $haH = $size * 0.44
  $space = $size * 0.075
  $top = ($size - ($haH + $space + $wordH)) / 2
  $g.FillPath((Get-Brush $Green), (New-HaPath ($size / 2) ($top + $haH / 2) $haH))
  Draw-Wordmark $g ($size / 2) ($top + $haH + $space + $wordH / 2) $wordW | Out-Null
  $bmp.Save((Join-Path $OutDir $item.n), [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()
}

# Wordmark alone on transparent: white letters for dark backgrounds, black for light ones.
foreach ($v in @(@{ n = "wordmark-white.png"; c = $White }, @{ n = "wordmark-black.png"; c = $Black })) {
  $ww = 420; $wh = [int]([Math]::Ceiling($ASC * $ww / $wordWidth)) + 16
  $bmp, $g = New-Canvas ($ww + 16) $wh
  Draw-Wordmark $g (($ww + 16) / 2) ($wh / 2) $ww $v.c | Out-Null
  $bmp.Save((Join-Path $OutDir $v.n), [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()
}

Write-Host "Brand images written to $OutDir"
