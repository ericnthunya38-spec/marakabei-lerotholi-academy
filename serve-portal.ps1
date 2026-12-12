# serve-portal.ps1 - Local web server for the School Portal
# Usage:  .\serve-portal.ps1            (serves the folder this script lives in, port 9000)
#         .\serve-portal.ps1 -Port 8080
#         .\serve-portal.ps1 -Root "D:\other\folder"
param(
    [int]$Port = 9000,
    [string]$Root = $PSScriptRoot
)

$Root = [System.IO.Path]::GetFullPath($Root)
if (-not (Test-Path $Root -PathType Container)) {
    Write-Host "Root folder not found: $Root" -ForegroundColor Red
    exit 1
}

$mime = @{
    ".html" = "text/html; charset=utf-8";  ".htm" = "text/html; charset=utf-8"
    ".css"  = "text/css; charset=utf-8";   ".js"  = "application/javascript; charset=utf-8"
    ".json" = "application/json";          ".txt" = "text/plain; charset=utf-8"
    ".jpg"  = "image/jpeg";  ".jpeg" = "image/jpeg"; ".png" = "image/png"
    ".gif"  = "image/gif";   ".webp" = "image/webp"; ".svg" = "image/svg+xml"
    ".ico"  = "image/x-icon"; ".woff2" = "font/woff2"; ".woff" = "font/woff"
    ".pdf"  = "application/pdf"
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$Port/")
$listener.Prefixes.Add("http://localhost:$Port/")

try {
    $listener.Start()
} catch {
    Write-Host "Failed to start: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}

Write-Host "-------------------------------------------------------" -ForegroundColor Green
Write-Host " Portal is LIVE at http://localhost:$Port/" -ForegroundColor Green
Write-Host " Serving: $Root" -ForegroundColor Green
Write-Host " Press Ctrl+C to stop." -ForegroundColor Yellow
Write-Host "-------------------------------------------------------" -ForegroundColor Green

function Send-Text($res, [int]$code, [string]$text) {
    $res.StatusCode = $code
    $b = [System.Text.Encoding]::UTF8.GetBytes($text)
    $res.ContentType = "text/plain; charset=utf-8"
    $res.ContentLength64 = $b.Length
    $res.OutputStream.Write($b, 0, $b.Length)
}

try {
    while ($listener.IsListening) {
        try { $ctx = $listener.GetContext() } catch { break }
        $res = $ctx.Response
        try {
            $urlPath = [System.Uri]::UnescapeDataString($ctx.Request.Url.LocalPath)
            if ($urlPath -eq "/") { $urlPath = "/index.html" }
            $rel  = $urlPath.TrimStart('/') -replace '/', [System.IO.Path]::DirectorySeparatorChar
            $file = [System.IO.Path]::GetFullPath((Join-Path $Root $rel))

            # Block path traversal (e.g. /../../secret.txt)
            if (-not $file.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase)) {
                Send-Text $res 403 "Forbidden"
            }
            elseif (Test-Path $file -PathType Leaf) {
                $ext = [System.IO.Path]::GetExtension($file).ToLower()
                $ct  = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { "application/octet-stream" }
                $bytes = [System.IO.File]::ReadAllBytes($file)
                $res.ContentType = $ct
                $res.ContentLength64 = $bytes.Length
                $res.OutputStream.Write($bytes, 0, $bytes.Length)
            }
            else {
                Send-Text $res 404 "Not Found"
            }
        } catch {
            Write-Host "Request error: $($_.Exception.Message)" -ForegroundColor DarkYellow
        } finally {
            try { $res.OutputStream.Close() } catch {}
        }
    }
} finally {
    $listener.Stop()
    $listener.Close()
}
