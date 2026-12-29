@echo off
rem Go "Cau noi may in" (BeautyStore) khoi may nay
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v BeautyStoreCauNoiMayIn /f >nul 2>&1
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { $_.CommandLine -like '*cau-noi-may-in.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
del /q "%LOCALAPPDATA%\BeautyStore\cau-noi-may-in.ps1" >nul 2>&1
echo Da go Cau noi may in khoi may nay. Web quan ly tren may nay se in qua hop thoai in cua Windows nhu truoc.
pause
