#!/bin/sh
set -e

warn() {
    echo "registryflow: $1"
}

if command -v systemctl >/dev/null 2>&1; then
    systemctl daemon-reload || warn "systemd reload failed"
    systemctl enable registryflow >/dev/null 2>&1 || warn "systemd enable failed"

    if [ -d /run/systemd/system ]; then
        systemctl restart registryflow || systemctl start registryflow || {
            warn "service start failed, check: journalctl -u registryflow"
        }
    fi
fi

if command -v rc-update >/dev/null 2>&1; then
    rc-update add registryflow default >/dev/null 2>&1 || warn "OpenRC enable failed"
fi

if command -v rc-service >/dev/null 2>&1; then
    rc-service registryflow restart || rc-service registryflow start || {
        warn "service start failed, check: rc-service registryflow status"
    }
fi
