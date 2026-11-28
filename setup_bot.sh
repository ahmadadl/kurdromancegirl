#!/usr/bin/env bash
set -e

read -rp "Enter TELEGRAM_BOT_TOKEN: " BOT_TOKEN
read -rp "Enter TELEGRAM_CHAT_ID: " CHAT_ID

if [ -z "$BOT_TOKEN" ] || [ -z "$CHAT_ID" ]; then
  echo "Error: Both TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are required."
  exit 1
fi

cat << ENVEOF > ~/full_romance/.env
TELEGRAM_BOT_TOKEN=$BOT_TOKEN
TELEGRAM_CHAT_ID=$CHAT_ID
ENVEOF

chmod 600 ~/full_romance/.env
echo "Saved to ~/full_romance/.env successfully."
