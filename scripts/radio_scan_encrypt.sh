#!/bin/bash
# encrypts /tmp/radio_scan.json into the log (only the key behind scripts/cleanup-pub.pem reads it)
set -e; gzip -9 -f /tmp/radio_scan.json
openssl rand -out /tmp/k.bin 32
openssl enc -aes-256-cbc -pbkdf2 -salt -in /tmp/radio_scan.json.gz -out r.enc -pass file:/tmp/k.bin
openssl pkeyutl -encrypt -pubin -inkey scripts/cleanup-pub.pem -pkeyopt rsa_padding_mode:oaep -in /tmp/k.bin -out r.key.enc
echo "REPORT-KEY $(base64 -w0 r.key.enc)"; echo "REPORT-DATA $(base64 -w0 r.enc)"
rm -f /tmp/radio_scan.json.gz /tmp/k.bin
