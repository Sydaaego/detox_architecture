#!/bin/bash
set -euo pipefail
name=hiling-review-4bb786a331df
cd "/opt/$name"
sha256sum --check SHA256SUMS
common=(--collect -p DynamicUser=yes -p User=hiling-review -p "StateDirectory=$name" -p StateDirectoryMode=0700
  -p NoNewPrivileges=yes -p PrivateTmp=yes -p ProtectHome=yes -p PrivateDevices=yes -p ProtectSystem=strict
  -p ProtectKernelTunables=yes -p ProtectKernelModules=yes -p ProtectControlGroups=yes -p RestrictSUIDSGID=yes
  -p TasksMax=180 -p CPUQuota=145% -p 'CapabilityBoundingSet=' -p UMask=0077)
case "$1" in
  build)
    ! systemctl is-active --quiet "$name.service" || exit 1
    systemd-run "${common[@]}" --unit="$name-build" -p MemoryMax=950M -p RuntimeMaxSec=900 -p Nice=10 /bin/bash "$PWD/native-build.sh"
    ;;
  run)
    ! systemctl is-active --quiet "$name-build.service" || exit 1
    systemd-run "${common[@]}" --unit="$name" -p PrivateNetwork=yes -p "RuntimeDirectory=$name" -p RuntimeDirectoryMode=0700 -p MemoryMax=850M -p RuntimeMaxSec=7300 /bin/bash "$PWD/native-run.sh"
    ;;
  *) exit 2;;
esac
