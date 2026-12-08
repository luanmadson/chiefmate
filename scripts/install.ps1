# Installs Chiefmate on Windows. Safe to run again at any time: it replaces what already exists.
#  1. starts Chiefmate in the background when you sign in to Windows;
#  2. wakes the computer from sleep 3 minutes before each scheduled mission (config/chiefmate.json);
#  3. creates the "Chiefmate" app shortcuts on the desktop and in the Start menu;
#  4. registers the chiefmate: address, which the notifications use to open the app;
#  5. checks Chiefmate from outside it every 10 minutes (the watchdog: node src\cli.mjs watch);
#  6. removes the old "Chiefmate SOS" shortcut from the desktop, when an earlier version left one;
#  7. creates the "Chiefmate terminal" shortcut on the desktop, which opens your free Claude Code on Chiefmate itself;
#  8. checks that the agents can read PDF pages (poppler's pdftoppm) and says how to install it when missing.
# Run it again after changing the missions' schedules.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$startHidden = Join-Path $root 'scripts\start-hidden.vbs'
$openApp = Join-Path $root 'scripts\open.vbs'
$icon = Join-Path $root 'ui\chiefmate.ico'
$wscript = Join-Path $env:SystemRoot 'System32\wscript.exe'
$configFile = Join-Path $root 'config\chiefmate.json'
if (-not (Test-Path $configFile)) {
  Copy-Item (Join-Path $root 'config\example.json') $configFile
  Write-Host "Settings created from the example: $configFile"
}
$config = Get-Content $configFile -Raw -Encoding UTF8 | ConvertFrom-Json
$action = New-ScheduledTaskAction -Execute $wscript -Argument "`"$startHidden`"" -WorkingDirectory $root
$noLimit = [TimeSpan]::Zero

# 1. Start at sign-in
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit $noLimit -MultipleInstances IgnoreNew
$logon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
Register-ScheduledTask -TaskPath '\Chiefmate\' -TaskName 'Start at sign-in' -Action $action -Trigger $logon -Settings $settings -Description 'Starts Chiefmate in the background when you sign in to Windows.' -Force | Out-Null
Write-Host 'Task created: start Chiefmate at sign-in.'

# 2. Wake up before the scheduled missions
$dayNames = @{ sun = 'Sunday'; mon = 'Monday'; tue = 'Tuesday'; wed = 'Wednesday'; thu = 'Thursday'; fri = 'Friday'; sat = 'Saturday' }
$triggers = @()
foreach ($mission in $config.missions.PSObject.Properties) {
  $schedule = $mission.Value.schedule
  if (-not $schedule -or -not $schedule.days) { continue }
  # Suspended, on its own or with its project (src/standing.mjs): it keeps its schedule but never runs, so no wake-up.
  if ($mission.Value.suspended) {
    Write-Host ("Mission {0}: suspended, no wake-up" -f $mission.Name)
    continue
  }
  $days = @($schedule.days | ForEach-Object { $dayNames[$_.Substring(0, 3).ToLower()] } | Where-Object { $_ })
  if ($days.Count -eq 0) { continue }
  $time = [datetime]::ParseExact($schedule.time, 'HH:mm', $null).AddMinutes(-3)
  $triggers += New-ScheduledTaskTrigger -Weekly -DaysOfWeek $days -At $time
  Write-Host ("Mission {0}: wakes the computer on {1} at {2}" -f $mission.Name, ($days -join ', '), $time.ToString('HH:mm'))
}
if ($triggers.Count -gt 0) {
  $wake = New-ScheduledTaskSettingsSet -WakeToRun -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit $noLimit -MultipleInstances IgnoreNew
  Register-ScheduledTask -TaskPath '\Chiefmate\' -TaskName 'Wake for missions' -Action $action -Trigger $triggers -Settings $wake -Description 'Wakes the computer from sleep before the scheduled Chiefmate missions.' -Force | Out-Null
  Write-Host 'Task created: wake the computer before the missions.'
} elseif (Get-ScheduledTask -TaskPath '\Chiefmate\' -TaskName 'Wake for missions' -ErrorAction SilentlyContinue) {
  Unregister-ScheduledTask -TaskPath '\Chiefmate\' -TaskName 'Wake for missions' -Confirm:$false
  Write-Host 'No scheduled missions: the wake-up task was removed.'
}

# 3. App shortcuts on the desktop and in the Start menu (they open the app window, with no browser bar)
foreach ($folder in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
  $target = Join-Path $folder 'Chiefmate.lnk'
  $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($target)
  $shortcut.TargetPath = $wscript
  $shortcut.Arguments = "`"$openApp`""
  $shortcut.WorkingDirectory = $root
  $shortcut.Description = 'Chiefmate: a command center for AI agents'
  $shortcut.IconLocation = "$icon,0"
  $shortcut.Save()
  Write-Host "Shortcut created: $target"
}

# 4. The chiefmate: address (Windows notifications open the app on the right section)
$key = 'HKCU:\Software\Classes\chiefmate'
New-Item -Path $key -Force | Out-Null
Set-ItemProperty -Path $key -Name '(Default)' -Value 'URL:Chiefmate'
Set-ItemProperty -Path $key -Name 'URL Protocol' -Value ''
New-Item -Path "$key\DefaultIcon" -Force | Out-Null
Set-ItemProperty -Path "$key\DefaultIcon" -Name '(Default)' -Value "$icon,0"
New-Item -Path "$key\shell\open\command" -Force | Out-Null
Set-ItemProperty -Path "$key\shell\open\command" -Name '(Default)' -Value "`"$wscript`" `"$openApp`" `"%1`""
Write-Host 'Address chiefmate: registered.'

# 5. The watchdog: every 10 minutes, while you are signed in, a check of Chiefmate from outside its process
$watchAction = New-ScheduledTaskAction -Execute $wscript -Argument "`"$(Join-Path $root 'scripts\watch.vbs')`"" -WorkingDirectory $root
$every = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 10)
$watchSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskPath '\Chiefmate\' -TaskName 'Watchdog' -Action $watchAction -Trigger $every -Settings $watchSettings -Description 'Checks Chiefmate from outside it every 10 minutes, starts it again when its server went down and tells you what it finds.' -Force | Out-Null
Write-Host 'Task created: the watchdog checks Chiefmate every 10 minutes.'

# 6. The SOS shortcut an earlier version left on the desktop (whatever its name in your language: the one that opens
#    scripts\sos.vbs), removed: the SOS is gone.
$shell = New-Object -ComObject WScript.Shell
Get-ChildItem ([Environment]::GetFolderPath('Desktop')) -Filter '*.lnk' | Where-Object { $shell.CreateShortcut($_.FullName).Arguments -like '*scripts\sos.vbs*' } | ForEach-Object {
  Remove-Item $_.FullName
  Write-Host "Old shortcut removed from the desktop: $($_.BaseName)"
}

# 7. The free terminal's shortcut on the desktop: your Claude Code on Chiefmate itself, in a window of its own, even
#    with Chiefmate's app or server stopped or stuck (scripts\terminal.vbs). Named in your language, from the app's
#    translations.
$terminalName = 'Chiefmate terminal'
$locale = Join-Path $root "ui\locales\$($config.language).json"
if ($config.language -and (Test-Path $locale) -and ((Get-Content $locale -Raw -Encoding UTF8) -match '"Chiefmate terminal":\s*"([^"\\]+)"')) { $terminalName = $Matches[1] -replace '[\\/:*?"<>|]', '' }
$terminal = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) "$terminalName.lnk"))
$terminal.TargetPath = $wscript
$terminal.Arguments = "`"$(Join-Path $root 'scripts\terminal.vbs')`""
$terminal.WorkingDirectory = $root
$terminal.Description = 'Chiefmate: your free Claude Code on Chiefmate itself, even with Chiefmate stopped'
$terminal.IconLocation = "$icon,0"
$terminal.Save()
Write-Host "Shortcut created on the desktop: $terminalName"

# 8. PDF pages: Claude Code's reading tool draws them with pdftoppm, from poppler. Looked for in the saved PATH too, so
#    an install this window doesn't see yet counts. It only tells you: nothing is installed.
$saved = @('User', 'Machine') | ForEach-Object { [Environment]::GetEnvironmentVariable('Path', $_) -split ';' } | Where-Object { $_ }
$inPath = Get-Command pdftoppm.exe -CommandType Application -ErrorAction SilentlyContinue
$inSaved = $saved | Where-Object { Test-Path -LiteralPath ($_.Trim('"').TrimEnd('\') + '\pdftoppm.exe') -ErrorAction SilentlyContinue }
if ($inPath -or $inSaved) {
  Write-Host 'PDF reading: poppler found.'
} else {
  Write-Warning 'PDF reading: poppler (pdftoppm) is missing, so the agents cannot open PDF pages, such as scanned bills. To install it: winget install --id oschwartz10612.Poppler --exact. Then stop Chiefmate (the mark at the top of the app, Stop Chiefmate) and open it again from its shortcut.'
}
