@echo off
rem Cai nut "Tat may tinh" cho web quan ly BeautyStore (chi can chay 1 lan tren moi may, khong can quyen quan tri).
rem Dang ky 2 lien ket: bstatmay:// = tat may sau 30 giay, bshuytatmay:// = huy lenh tat may.
reg add "HKCU\Software\Classes\bstatmay" /ve /d "URL:Tat may tinh (BeautyStore)" /f >nul
reg add "HKCU\Software\Classes\bstatmay" /v "URL Protocol" /d "" /f >nul
reg add "HKCU\Software\Classes\bstatmay\shell\open\command" /ve /d "\"%SystemRoot%\System32\shutdown.exe\" /s /t 30 /c \"May tinh se tat sau 30 giay. Bam Huy tat may tren web quan ly neu muon dung lai.\"" /f >nul
reg add "HKCU\Software\Classes\bshuytatmay" /ve /d "URL:Huy tat may tinh (BeautyStore)" /f >nul
reg add "HKCU\Software\Classes\bshuytatmay" /v "URL Protocol" /d "" /f >nul
reg add "HKCU\Software\Classes\bshuytatmay\shell\open\command" /ve /d "\"%SystemRoot%\System32\shutdown.exe\" /a" /f >nul
echo.
echo Da cai xong nut "Tat may tinh" cho may nay.
echo Mo web quan ly ^> Cai dat ^> Tat may tinh de dung. Lan dau trinh duyet se hoi "Mo shutdown.exe?": tick "Luon cho phep" roi bam Mo.
echo.
pause
