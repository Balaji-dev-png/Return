main :: IO ()
main = do
  line <- getLine
  putStrLn ("ECHO:" ++ filter (/= '\r') line)
