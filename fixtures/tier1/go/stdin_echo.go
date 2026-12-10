package main
import (
    "bufio"
    "fmt"
    "os"
    "strings"
)
func main() {
    r := bufio.NewReader(os.Stdin)
    s, _ := r.ReadString('\n')
    fmt.Printf("ECHO:%s\n", strings.TrimSpace(s))
}
