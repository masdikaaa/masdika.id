/**
 * Lightweight POSIX sh systemctl shim for unprivileged Kubernetes NAT VPS containers
 * where PID 1 is sshd instead of systemd. Allows standard commands like
 * `systemctl enable --now nginx`, `systemctl start/stop/restart/reload/status`
 * without requiring privileged containers or CAP_SYS_ADMIN.
 */
const SYSTEMCTL_SHIM_SCRIPT = `#!/bin/sh
# MASDIKA_SYSTEMCTL_SHIM
set -u

STATE_DIR="/run/masdika-systemd"
mkdir -p "$STATE_DIR" /etc/systemd/system/multi-user.target.wants /var/log 2>/dev/null || true

NOW_FLAG=0
QUIET=0
CMD=""
UNITS=""

for arg in "$@"; do
  case "$arg" in
    --now) NOW_FLAG=1 ;;
    -q|--quiet) QUIET=1 ;;
    --no-pager|-l|--full|--system|--plain|--no-legend|--no-block) ;;
    -*) ;;
    *)
      if [ -z "$CMD" ]; then
        CMD="$arg"
      else
        UNITS="$UNITS $arg"
      fi
      ;;
  esac
done

[ -z "$CMD" ] && CMD="list-units"

find_unit_file() {
  u="$1"
  case "$u" in *.service) ;; *) u="$u.service" ;; esac
  for d in /etc/systemd/system /usr/local/lib/systemd/system /usr/lib/systemd/system /lib/systemd/system; do
    if [ -f "$d/$u" ]; then
      printf '%s' "$d/$u"
      return 0
    fi
  done
  return 1
}

unit_base() {
  b=$(basename "$1")
  printf '%s' "\${b%.service}"
}

get_ini_val() {
  file="$1"
  key="$2"
  awk -F= -v k="$key" '
    /^[[:space:]]*\\[/ { in_sec = ($0 ~ /\\[Service\\]/); next }
    in_sec && $1 ~ "^[[:space:]]*" k "[[:space:]]*$" {
      sub(/^[^=]*=[[:space:]]*/, "");
      val=$0;
    }
    END { print val }
  ' "$file" 2>/dev/null
}

get_ini_multi() {
  file="$1"
  key="$2"
  awk -F= -v k="$key" '
    /^[[:space:]]*\\[/ { in_sec = ($0 ~ /\\[Service\\]/); next }
    in_sec && $1 ~ "^[[:space:]]*" k "[[:space:]]*$" {
      sub(/^[^=]*=[[:space:]]*/, "");
      print $0;
    }
  ' "$file" 2>/dev/null
}

clean_exec_cmd() {
  printf '%s' "$1" | sed -E 's/^[!@+-]+//'
}

is_alive() {
  p="$1"
  [ -n "$p" ] || return 1
  kill -0 "$p" 2>/dev/null || return 1
  st=$(ps -o stat= -p "$p" 2>/dev/null | tr -d ' ')
  case "$st" in Z*) return 1 ;; esac
  return 0
}

get_pid() {
  name=$(unit_base "$1")
  ufile=$(find_unit_file "$name" 2>/dev/null || true)
  pidfile=""
  if [ -n "$ufile" ]; then
    pidfile=$(get_ini_val "$ufile" "PIDFile")
  fi
  for pf in "$pidfile" "$STATE_DIR/$name.pid" "/run/$name.pid" "/var/run/$name.pid"; do
    if [ -n "$pf" ] && [ -f "$pf" ]; then
      p=$(cat "$pf" 2>/dev/null | tr -cd '0-9')
      if is_alive "$p"; then
        printf '%s' "$p"
        return 0
      fi
    fi
  done
  if [ -n "$ufile" ]; then
    ex=$(clean_exec_cmd "$(get_ini_val "$ufile" "ExecStart")")
    bin=$(printf '%s' "$ex" | awk '{print $1}')
    bname=$(basename "$bin" 2>/dev/null || true)
    if [ -n "$bname" ]; then
      for p in $(pgrep -x "$bname" 2>/dev/null || true); do
        if is_alive "$p"; then
          printf '%s' "$p"
          return 0
        fi
      done
    fi
  fi
  return 1
}

do_start() {
  name=$(unit_base "$1")
  if p=$(get_pid "$name"); then
    return 0
  fi
  ufile=$(find_unit_file "$name" 2>/dev/null || true)
  if [ -z "$ufile" ]; then
    if [ -x "/etc/init.d/$name" ]; then
      "/etc/init.d/$name" start
      return $?
    fi
    echo "Failed to start $name.service: Unit $name.service not found." >&2
    return 5
  fi

  svc_type=$(get_ini_val "$ufile" "Type")
  work_dir=$(get_ini_val "$ufile" "WorkingDirectory")
  svc_user=$(get_ini_val "$ufile" "User")
  pidfile=$(get_ini_val "$ufile" "PIDFile")
  exec_start=$(clean_exec_cmd "$(get_ini_val "$ufile" "ExecStart")")
  [ -z "$exec_start" ] && return 0

  # Run ExecStartPre commands
  get_ini_multi "$ufile" "ExecStartPre" | while IFS= read -r pre; do
    [ -z "$pre" ] && continue
    ignore_err=0
    case "$pre" in -*) ignore_err=1 ;; esac
    pre_cmd=$(clean_exec_cmd "$pre")
    if [ "$ignore_err" = "1" ]; then
      sh -c "$pre_cmd" >/dev/null 2>&1 || true
    else
      sh -c "$pre_cmd" || exit 1
    fi
  done || return 1

  [ -n "$work_dir" ] && [ -d "$work_dir" ] && cd "$work_dir"

  run_cmd="$exec_start"
  if [ -n "$svc_user" ] && [ "$svc_user" != "root" ] && id "$svc_user" >/dev/null 2>&1; then
    run_cmd="su -s /bin/sh $svc_user -c $(printf "'%s'" "$(printf '%s' "$exec_start" | sed "s/'/'\\\\''/g")")"
  fi

  if [ "$svc_type" = "forking" ]; then
    sh -c "$run_cmd"
    rc=$?
    [ $rc -ne 0 ] && return $rc
    i=0
    while [ $i -lt 20 ]; do
      if [ -n "$pidfile" ] && [ -f "$pidfile" ]; then
        cp -f "$pidfile" "$STATE_DIR/$name.pid" 2>/dev/null || true
        return 0
      fi
      sleep 0.1
      i=$((i + 1))
    done
    return 0
  elif [ "$svc_type" = "oneshot" ]; then
    sh -c "$run_cmd"
    return $?
  else
    nohup sh -c "exec $run_cmd" >"/var/log/masdika-svc-$name.log" 2>&1 </dev/null &
    bg_pid=$!
    printf '%s' "$bg_pid" > "$STATE_DIR/$name.pid"
    sleep 0.2
    return 0
  fi
}

do_stop() {
  name=$(unit_base "$1")
  ufile=$(find_unit_file "$name" 2>/dev/null || true)
  p=$(get_pid "$name" 2>/dev/null || true)
  if [ -n "$ufile" ]; then
    exec_stop=$(clean_exec_cmd "$(get_ini_val "$ufile" "ExecStop")")
    if [ -n "$exec_stop" ] && [ -n "$p" ]; then
      MAINPID="$p"
      export MAINPID
      sh -c "$exec_stop" >/dev/null 2>&1 || true
      sleep 0.3
    fi
  fi
  if [ -n "$p" ] && kill -0 "$p" 2>/dev/null; then
    kill "$p" 2>/dev/null || true
    sleep 0.3
    kill -9 "$p" 2>/dev/null || true
  elif [ -x "/etc/init.d/$name" ]; then
    "/etc/init.d/$name" stop >/dev/null 2>&1 || true
  fi
  rm -f "$STATE_DIR/$name.pid" 2>/dev/null || true
  return 0
}

do_reload() {
  name=$(unit_base "$1")
  ufile=$(find_unit_file "$name" 2>/dev/null || true)
  p=$(get_pid "$name" 2>/dev/null || true)
  if [ -z "$p" ]; then
    echo "$name.service is not active, cannot reload." >&2
    return 1
  fi
  if [ -n "$ufile" ]; then
    exec_reload=$(clean_exec_cmd "$(get_ini_val "$ufile" "ExecReload")")
    if [ -n "$exec_reload" ]; then
      MAINPID="$p"
      export MAINPID
      sh -c "$exec_reload"
      return $?
    fi
  fi
  kill -HUP "$p" 2>/dev/null || true
  return 0
}

do_enable() {
  name=$(unit_base "$1")
  ufile=$(find_unit_file "$name" 2>/dev/null || true)
  if [ -z "$ufile" ]; then
    echo "Failed to enable unit: Unit file $name.service does not exist." >&2
    return 1
  fi
  target="/etc/systemd/system/multi-user.target.wants/$name.service"
  if [ ! -e "$target" ]; then
    ln -sf "$ufile" "$target"
    [ "$QUIET" -eq 0 ] && echo "Created symlink '$target' -> '$ufile'."
  fi
  if [ "$NOW_FLAG" -eq 1 ]; then
    do_start "$name"
    return $?
  fi
  return 0
}

do_disable() {
  name=$(unit_base "$1")
  target="/etc/systemd/system/multi-user.target.wants/$name.service"
  if [ -L "$target" ] || [ -f "$target" ]; then
    rm -f "$target"
    [ "$QUIET" -eq 0 ] && echo "Removed '$target'."
  fi
  if [ "$NOW_FLAG" -eq 1 ]; then
    do_stop "$name"
    return $?
  fi
  return 0
}

do_status() {
  name=$(unit_base "$1")
  if [ "$name" = "docker" ] && [ -S /var/run/docker.sock ]; then
    echo "● docker.service"
    echo "     Loaded: loaded (Masdika Docker Engine)"
    echo "     Active: active (running) (/var/run/docker.sock)"
    return 0
  fi
  ufile=$(find_unit_file "$name" 2>/dev/null || true)
  if p=$(get_pid "$name"); then
    echo "● $name.service"
    [ -n "$ufile" ] && echo "     Loaded: loaded ($ufile)"
    echo "     Active: active (running) (PID $p)"
    return 0
  else
    echo "○ $name.service"
    [ -n "$ufile" ] && echo "     Loaded: loaded ($ufile)"
    echo "     Active: inactive (dead)"
    return 3
  fi
}

case "$CMD" in
  daemon-reload|daemon-reexec|reset-failed)
    exit 0
    ;;
  start)
    for u in $UNITS; do
      if [ "$(unit_base "$u")" = "docker" ] && [ -S /var/run/docker.sock ]; then continue; fi
      do_start "$u" || exit $?
    done
    ;;
  stop)
    for u in $UNITS; do do_stop "$u" || exit $?; done
    ;;
  restart|try-restart|reload-or-restart)
    for u in $UNITS; do do_stop "$u"; do_start "$u" || exit $?; done
    ;;
  reload)
    for u in $UNITS; do do_reload "$u" || exit $?; done
    ;;
  enable)
    for u in $UNITS; do do_enable "$u" || exit $?; done
    ;;
  disable)
    for u in $UNITS; do do_disable "$u" || exit $?; done
    ;;
  is-active)
    for u in $UNITS; do
      if [ "$(unit_base "$u")" = "docker" ] && [ -S /var/run/docker.sock ]; then
        [ "$QUIET" -eq 0 ] && echo "active"
      elif get_pid "$u" >/dev/null 2>&1; then
        [ "$QUIET" -eq 0 ] && echo "active"
      else
        [ "$QUIET" -eq 0 ] && echo "inactive"
        exit 3
      fi
    done
    ;;
  is-enabled)
    for u in $UNITS; do
      name=$(unit_base "$u")
      if [ -e "/etc/systemd/system/multi-user.target.wants/$name.service" ]; then
        [ "$QUIET" -eq 0 ] && echo "enabled"
      else
        [ "$QUIET" -eq 0 ] && echo "disabled"
        exit 1
      fi
    done
    ;;
  status)
    rc=0
    for u in $UNITS; do do_status "$u" || rc=$?; done
    exit $rc
    ;;
  list-units|list-unit-files)
    for f in /etc/systemd/system/multi-user.target.wants/*.service; do
      [ -e "$f" ] || continue
      name=$(unit_base "$f")
      if get_pid "$name" >/dev/null 2>&1; then
        echo "$name.service  loaded active running"
      else
        echo "$name.service  loaded inactive dead"
      fi
    done
    ;;
  *)
    echo "systemctl shim: unsupported command '$CMD'" >&2
    exit 1
    ;;
esac
`;

export const SYSTEMCTL_SHIM_B64 = Buffer.from(SYSTEMCTL_SHIM_SCRIPT, 'utf8').toString('base64');
