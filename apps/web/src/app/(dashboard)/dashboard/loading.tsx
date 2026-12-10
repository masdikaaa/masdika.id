import { RefreshCw } from "lucide-react";

export default function Loading() {
  return (
    <div className="min-h-[60vh] w-full flex items-center justify-center">
      <RefreshCw className="w-12 h-12 text-cyan-500 animate-spin" />
    </div>
  );
}
