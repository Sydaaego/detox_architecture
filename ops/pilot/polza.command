#!/bin/bash
set -euo pipefail
umask 077
file="$HOME/.hiling-polza"
if test -e "$file"; then echo 'Настройки уже существуют.'; exit 1; fi
read -r -p 'Модель Polza в формате поставщик/модель: ' model
read -r -s -p 'Ключ Polza (ввод скрыт): ' key
echo
test -n "$key" && test -n "$model" || exit 1
set -C
printf '%s\n%s\n' "$key" "$model" > "$file"
unset key
echo 'Сохранено локально. Запрос не отправлен.'
