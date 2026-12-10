$line = [Console]::In.ReadLine()
Write-Output ("ECHO:" + ($line -replace "\r?\n", ""))
