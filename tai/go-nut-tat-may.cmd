@echo off
rem Go nut "Tat may tinh" cua web quan ly BeautyStore khoi may nay
reg delete "HKCU\Software\Classes\bstatmay" /f >/dev/null 2>&1
reg delete "HKCU\Software\Classes\bshuytatmay" /f >/dev/null 2>&1
echo Da go nut "Tat may tinh" khoi may nay.
pause
