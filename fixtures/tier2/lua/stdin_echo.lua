local line = io.read("*l") or ""
line = line:gsub("\r$", "")
print("ECHO:" .. line)
