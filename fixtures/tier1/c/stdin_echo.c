#include <stdio.h>
#include <string.h>
int main(void) {
    char buf[256] = {0};
    if (fgets(buf, sizeof(buf), stdin)) {
        buf[strcspn(buf, "\r\n")] = 0;
        printf("ECHO:%s\n", buf);
    }
    return 0;
}
