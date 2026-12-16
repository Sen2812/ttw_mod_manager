# Render build/icon.svg shapes to 1024x1024 PNG (no external deps).
Add-Type -AssemblyName System.Drawing

$buildPath = Join-Path $PSScriptRoot "../build/icon.png"
$publicPath = Join-Path $PSScriptRoot "../public/icon.png"

function New-Color($hex) {
  $hex = $hex.TrimStart('#')
  return [System.Drawing.Color]::FromArgb(
    255,
    [Convert]::ToInt32($hex.Substring(0, 2), 16),
    [Convert]::ToInt32($hex.Substring(2, 2), 16),
    [Convert]::ToInt32($hex.Substring(4, 2), 16)
  )
}

$bmp = New-Object System.Drawing.Bitmap 1024, 1024
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.Clear([System.Drawing.Color]::Transparent)
[xml]$icon = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot "../build/icon.svg")
$brush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::Transparent)
foreach ($layer in $icon.svg.polygon) {
  $brush.Color = New-Color $layer.fill
  [System.Drawing.Point[]]$points = foreach ($pair in $layer.points.Split(' ')) {
    $x, $y = $pair.Split(',')
    [System.Drawing.Point]::new([int]$x, [int]$y)
  }
  $g.FillPolygon($brush, $points)
}
$brush.Dispose()

$bmp.Save($buildPath, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Save($publicPath, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()

Write-Host "Rendered 1024x1024 icon from vector spec"
