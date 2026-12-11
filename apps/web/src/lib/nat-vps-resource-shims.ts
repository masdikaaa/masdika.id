/**
 * Lightweight POSIX sh shims for df, free, nproc, and lscpu inside NAT VPS
 * containers so resource commands accurately reflect the container's cgroup &
 * purchased plan allocation (NAT_CPU_SHARES, NAT_MEMORY_MB, NAT_STORAGE_GB)
 * instead of leaking the underlying Kubernetes host specs.
 */

const NPROC_SHIM = `#!/bin/sh
# MASDIKA_RESOURCE_SHIM
[ -r /etc/masdika-resources ] && . /etc/masdika-resources
awk -v c="\${NAT_CPU_SHARES:-1}" 'BEGIN{ n=c+0; if(n<1)n=1; if(n!=int(n))n=int(n)+1; printf "%d\\n", n }'
`;

const LSCPU_SHIM = `#!/bin/sh
# MASDIKA_RESOURCE_SHIM
[ -r /etc/masdika-resources ] && . /etc/masdika-resources
REAL_BIN="/usr/bin/lscpu.real"
[ -x "$REAL_BIN" ] || REAL_BIN="/usr/bin/lscpu"
CORES=$(awk -v c="\${NAT_CPU_SHARES:-1}" 'BEGIN{ n=c+0; if(n<1)n=1; if(n!=int(n))n=int(n)+1; printf "%d", n }')
LIST="0"
[ "$CORES" -gt 1 ] && LIST="0-$((CORES - 1))"
"$REAL_BIN" "$@" 2>/dev/null | awk -v cores="$CORES" -v list="$LIST" '
  /^CPU\\(s\\):/ { printf "%-29s%s\\n", "CPU(s):", cores; next }
  /^On-line CPU\\(s\\) list:/ { printf "%-29s%s\\n", "On-line CPU(s) list:", list; next }
  /^Core\\(s\\) per socket:/ { printf "%-29s%s\\n", "Core(s) per socket:", cores; next }
  { print }
'
`;

const FREE_SHIM = `#!/bin/sh
# MASDIKA_RESOURCE_SHIM
[ -r /etc/masdika-resources ] && . /etc/masdika-resources
MODE="k"
for a in "$@"; do
  case "$a" in
    -h|--human) MODE="h" ;;
    -m|--mebi) MODE="m" ;;
    -g|--gibi) MODE="g" ;;
    -b|--bytes) MODE="b" ;;
    -k|--kibi) MODE="k" ;;
  esac
done

TOTAL_MB="\${NAT_MEMORY_MB:-512}"
TOTAL_B=$(awk -v m="$TOTAL_MB" 'BEGIN{ printf "%.0f", m * 1048576 }')
USED_B=0
CACHE_B=0
if [ -r /sys/fs/cgroup/memory.stat ]; then
  USED_B=$(awk '/^(anon|kernel|kernel_stack|pagetables) /{s+=$2} END{printf "%.0f", s+0}' /sys/fs/cgroup/memory.stat 2>/dev/null || echo 0)
  CACHE_B=$(awk '/^file /{printf "%.0f", $2+0}' /sys/fs/cgroup/memory.stat 2>/dev/null || echo 0)
elif [ -r /sys/fs/cgroup/memory.current ]; then
  USED_B=$(cat /sys/fs/cgroup/memory.current 2>/dev/null || echo 0)
elif [ -r /sys/fs/cgroup/memory/memory.usage_in_bytes ]; then
  USED_B=$(cat /sys/fs/cgroup/memory/memory.usage_in_bytes 2>/dev/null || echo 0)
fi
[ -n "$USED_B" ] || USED_B=0
[ -n "$CACHE_B" ] || CACHE_B=0
DIND_B=0
if [ -r /var/run/docker-sock/dind-mem.bytes ]; then
  DIND_B=$(cat /var/run/docker-sock/dind-mem.bytes 2>/dev/null || echo 0)
fi
[ -n "$DIND_B" ] || DIND_B=0
USED_B=$((USED_B + DIND_B))
DIND_CB=0
if [ -r /var/run/docker-sock/dind-cache.bytes ]; then
  DIND_CB=$(cat /var/run/docker-sock/dind-cache.bytes 2>/dev/null || echo 0)
fi
[ -n "$DIND_CB" ] || DIND_CB=0
CACHE_B=$((CACHE_B + DIND_CB))

awk -v tot="$TOTAL_B" -v used="$USED_B" -v cache="$CACHE_B" -v mode="$MODE" '
function fmt(b,   v) {
  if (mode == "b") return sprintf("%.0f", b)
  if (mode == "k") return sprintf("%.0f", b / 1024)
  if (mode == "m") return sprintf("%.0f", b / 1048576)
  if (mode == "g") return sprintf("%.0f", b / 1073741824)
  if (b >= 1073741824) return sprintf("%.1fGi", b / 1073741824)
  if (b >= 1048576) return sprintf("%.0fMi", b / 1048576)
  if (b >= 1024) return sprintf("%.0fKi", b / 1024)
  return sprintf("%.0fB", b)
}
BEGIN {
  if (used + 0 > tot + 0) used = tot
  avail_b = tot - used
  if (avail_b < 0) avail_b = 0
  if (cache + 0 > avail_b + 0) cache = avail_b
  free_b = avail_b - cache
  if (free_b < 0) free_b = 0
  printf "               total        used        free      shared  buff/cache   available\\n"
  printf "Mem:     %11s %11s %11s %11s %11s %11s\\n", fmt(tot), fmt(used), fmt(free_b), fmt(0), fmt(cache), fmt(avail_b)
  printf "Swap:    %11s %11s %11s\\n", fmt(0), fmt(0), fmt(0)
}'
`;

const DF_SHIM = `#!/bin/sh
# MASDIKA_RESOURCE_SHIM
[ -r /etc/masdika-resources ] && . /etc/masdika-resources
MODE="k"
for a in "$@"; do
  case "$a" in
    -h|--human-readable|-Ph) MODE="h" ;;
    -m|--megabytes|-Pm) MODE="m" ;;
    -k|--kilobytes|-Pk) MODE="k" ;;
    -B1|-PB1) MODE="b" ;;
  esac
done

TOTAL_GB="\${NAT_STORAGE_GB:-10}"
USED_KB=$(du -sk /usr /etc /var /root /home /opt /srv 2>/dev/null | awk '{s+=$1} END{printf "%.0f", s+0}')
[ -n "$USED_KB" ] || USED_KB=0
DIND_KB=0
if [ -r /var/run/docker-sock/dind-disk.kb ]; then
  DIND_KB=$(cat /var/run/docker-sock/dind-disk.kb 2>/dev/null || echo 0)
fi
[ -n "$DIND_KB" ] || DIND_KB=0
USED_KB=$((USED_KB + DIND_KB))

awk -v gb="$TOTAL_GB" -v ukb="$USED_KB" -v mode="$MODE" '
function fmt(kb) {
  if (mode == "b") return sprintf("%.0f", kb * 1024)
  if (mode == "k") return sprintf("%.0f", kb)
  if (mode == "m") return sprintf("%.0fM", kb / 1024)
  if (kb >= 1048576) {
    g = kb / 1048576
    return (g >= 10) ? sprintf("%.0fG", g) : sprintf("%.1fG", g)
  }
  if (kb >= 1024) return sprintf("%.0fM", kb / 1024)
  return sprintf("%.0fK", kb)
}
BEGIN {
  tot_kb = gb * 1048576
  if (ukb > tot_kb) ukb = tot_kb
  avail_kb = tot_kb - ukb
  pct = (tot_kb > 0) ? int((ukb * 100 / tot_kb) + 0.5) : 0
  if (pct < 1 && ukb > 0) pct = 1
  if (mode == "h") {
    printf "%-15s %5s %5s %5s %4s %s\\n", "Filesystem", "Size", "Used", "Avail", "Use%", "Mounted on"
  } else {
    printf "%-15s %10s %10s %10s %4s %s\\n", "Filesystem", "1K-blocks", "Used", "Available", "Use%", "Mounted on"
  }
  if (mode == "h") {
    printf "%-15s %5s %5s %5s %3d%% %s\\n", "/dev/vda1", fmt(tot_kb), fmt(ukb), fmt(avail_kb), pct, "/"
  } else {
    printf "%-15s %10s %10s %10s %3d%% %s\\n", "/dev/vda1", fmt(tot_kb), fmt(ukb), fmt(avail_kb), pct, "/"
  }
}'
`;

export const NPROC_SHIM_B64 = Buffer.from(NPROC_SHIM, 'utf8').toString('base64');
export const LSCPU_SHIM_B64 = Buffer.from(LSCPU_SHIM, 'utf8').toString('base64');
export const FREE_SHIM_B64 = Buffer.from(FREE_SHIM, 'utf8').toString('base64');
export const DF_SHIM_B64 = Buffer.from(DF_SHIM, 'utf8').toString('base64');
