@echo off
rem Go chuong trinh nhan lenh tat may tu xa (BeautyStore) khoi may nay
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v BeautyStoreTatMayTuXa /f >nul 2>&1
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { $_.CommandLine -like '*tat-may-tu-xa.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
del /q "%LOCALAPPDATA%\BeautyStore\tat-may-tu-xa.ps1" >nul 2>&1
echo Da go chuong trinh nhan lenh tat may tu xa khoi may nay.
echo Nho bam "Xoa" may nay trong web quan ly ^> Cai dat ^> Tat may quay tu xa.
pause
