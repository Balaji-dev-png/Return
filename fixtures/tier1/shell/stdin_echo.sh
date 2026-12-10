#!/usr/bin/env bash
IFS= read -r line
echo "ECHO:${line%$'\r'}"
