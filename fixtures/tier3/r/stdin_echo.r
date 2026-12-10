con <- file("stdin")
line <- trimws(readLines(con, n = 1, warn = FALSE))
close(con)
cat(paste0("ECHO:", line, "\n"))
