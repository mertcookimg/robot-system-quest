# Copyright 2026 Masato Kobayashi
# SPDX-License-Identifier: Apache-2.0
# Run in Windows PowerShell after replacing the source image.
# Only resamples the image for the lesson; no creative image editing.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$assetDirectory = Join-Path $PSScriptRoot '../src/assets/image-basics'
$sourcePath = (Resolve-Path -LiteralPath (Join-Path $assetDirectory 'still-life.png')).Path
$imageWidth = 220
$imageHeight = 160
$source = [System.Drawing.Image]::FromFile($sourcePath)
$bitmap = [System.Drawing.Bitmap]::new($imageWidth, $imageHeight)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
try {
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.Clear([System.Drawing.Color]::White)
    # Fit the whole composition, retaining the source aspect ratio.
    $scale = [Math]::Min($imageWidth / $source.Width, $imageHeight / $source.Height)
    $drawWidth = [single]($source.Width * $scale)
    $drawHeight = [single]($source.Height * $scale)
    $graphics.DrawImage($source, [single](($imageWidth - $drawWidth) / 2), [single](($imageHeight - $drawHeight) / 2), $drawWidth, $drawHeight)
    $rgb = [byte[]]::new($imageWidth * $imageHeight * 3)
    for ($y = 0; $y -lt $imageHeight; $y++) {
        for ($x = 0; $x -lt $imageWidth; $x++) {
            $pixel = $bitmap.GetPixel($x, $y)
            $offset = ($y * $imageWidth + $x) * 3
            $rgb[$offset] = $pixel.R
            $rgb[$offset + 1] = $pixel.G
            $rgb[$offset + 2] = $pixel.B
        }
    }
    $data = [ordered]@{ width = $imageWidth; height = $imageHeight; rgb = [Convert]::ToBase64String($rgb) }
    $outputPath = Join-Path $assetDirectory 'still-life.rgb.json'
    [System.IO.File]::WriteAllText($outputPath, ($data | ConvertTo-Json -Compress) + "`n", [System.Text.UTF8Encoding]::new($false))
    Write-Output "Prepared $imageWidth x $imageHeight RGB sample: $outputPath"
} finally {
    $graphics.Dispose()
    $bitmap.Dispose()
    $source.Dispose()
}
