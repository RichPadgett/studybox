#!/usr/bin/env python3
"""Print a compact sample of a transcript (start, middle, end) for writing a short description."""
import sys
text = open(sys.argv[1], encoding="utf-8").read()
n = len(text)
if n <= 7000:
    print(text)
else:
    mid = n // 2
    print(text[:3500], "\n[...]\n", text[mid-1000:mid+1000], "\n[...]\n", text[-1500:])
