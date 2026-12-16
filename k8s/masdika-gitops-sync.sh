#!/usr/bin/env bash
set -e

MANIFEST_URL="https://raw.githubusercontent.com/masdikaaa/masdika.id/master/k8s/app/deployment.yaml"
REMOTE_IMAGE=$(curl -sSL "$MANIFEST_URL" | grep -m1 "image: andikaferdialvianto/masdika-id:" | awk '{print $2}')

if [ -z "$REMOTE_IMAGE" ]; then
  exit 0
fi

CURRENT_IMAGE=$(kubectl get deployment masdika-app -n masdika -o jsonpath='{.spec.template.spec.containers[0].image}' 2>/dev/null || echo "none")

if [ "$REMOTE_IMAGE" != "$CURRENT_IMAGE" ]; then
  echo "$(date): Found new image in GitOps manifest: $REMOTE_IMAGE (current: $CURRENT_IMAGE). Applying update..."
  kubectl apply -f "$MANIFEST_URL" -n masdika
  kubectl rollout status deployment/masdika-app -n masdika --timeout=180s
  kubectl rollout status deployment/masdika-worker -n masdika --timeout=360s
  echo "$(date): Deployment updated and healthy: $REMOTE_IMAGE"

  # Post-CI/CD instant cleanup: remove unused container images & finished/failed pods
  k3s crictl rmi --prune >/dev/null 2>&1 || true
  kubectl delete pod -A --field-selector=status.phase==Succeeded --ignore-not-found >/dev/null 2>&1 || true
  kubectl delete pod -A --field-selector=status.phase==Failed --ignore-not-found >/dev/null 2>&1 || true
  echo "$(date): Post-deploy cleanup completed (unused images & stale pods pruned)."
fi

# Keep GitOps sync log bounded (< 5 MB)
if [ -f /var/log/masdika-gitops.log ] && [ "$(stat -c%s /var/log/masdika-gitops.log 2>/dev/null || echo 0)" -gt 5242880 ]; then
  tail -n 500 /var/log/masdika-gitops.log > /var/log/masdika-gitops.log.tmp && mv /var/log/masdika-gitops.log.tmp /var/log/masdika-gitops.log
fi

