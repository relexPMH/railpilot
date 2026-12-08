param(
  [Parameter(Mandatory)] [string] $CitiesZip,
  [Parameter(Mandatory)] [string] $NamesZip
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Read-ZipLines([string] $Path, [string] $Entry, [scriptblock] $Read) {
  $archive = [IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $Path).Path)
  try {
    $reader = [IO.StreamReader]::new($archive.GetEntry($Entry).Open())
    try {
      while ($null -ne ($line = $reader.ReadLine())) { & $Read ($line.Split([char]9)) }
    } finally { $reader.Dispose() }
  } finally { $archive.Dispose() }
}

$cities = @{}
Read-ZipLines $CitiesZip 'cities15000.txt' {
  param($row)
  if ($row[8] -ne 'DE' -or $row[6] -ne 'P') { return }
  $cities[$row[0]] = @{
    Name = $row[1]
    Latitude = [math]::Round([double]::Parse($row[4], [cultureinfo]::InvariantCulture), 5)
    Longitude = [math]::Round([double]::Parse($row[5], [cultureinfo]::InvariantCulture), 5)
    PreferredGerman = $null
    Population = [int]$row[14]
    Names = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  }
  [void]$cities[$row[0]].Names.Add($row[1])
  [void]$cities[$row[0]].Names.Add($row[2])
}

Read-ZipLines $NamesZip 'DE.txt' {
  param($row)
  $city = $cities[$row[1]]
  if (!$city -or $row[2] -notmatch '^(de|en|zh|cmn|yue)(-|$)' -or $row[7] -eq '1' -or $row[9]) { return }
  $name = $row[3].Trim()
  if ($name.Length -lt 2 -or $name -notmatch '\p{L}') { return }
  [void]$city.Names.Add($name)
  if ($row[2] -eq 'de' -and $row[4] -eq '1' -and $row[6] -ne '1') { $city.PreferredGerman ??= $name }
}

$rows = @($cities.Values | Sort-Object -Property @{ Expression = { $_.Population }; Descending = $true }, Name | ForEach-Object {
  $name = $_.PreferredGerman ?? $_.Name
  $aliases = @($_.Names | Where-Object { $_ -cne $name } | Sort-Object -Culture 'de-DE')
  ConvertTo-Json -Compress -InputObject @($name, $_.Latitude, $_.Longitude, $aliases)
})
$target = Join-Path $PSScriptRoot '../src/german-cities.json'
Set-Content -LiteralPath $target -Encoding utf8 -Value ("[`n" + ($rows -join ",`n") + "`n]")
Write-Output "Generated $($rows.Count) German city entries."
