import { useState, useEffect, useMemo } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Sparkles } from "lucide-react";
import changelogData from "@/data/changelog.json";

const CHANGELOG_KEY = "matrixcore-changelog-last-read";

interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  description: string;
}

function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function getLatestVersion(entries: ChangelogEntry[]): string {
  return entries.reduce((max, e) => compareSemver(e.version, max) > 0 ? e.version : max, "0.0.0");
}

export function useChangelogBadge() {
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    const lastRead = localStorage.getItem(CHANGELOG_KEY);
    const entries = changelogData as ChangelogEntry[];
    if (!lastRead) {
      setUnreadCount(entries.length);
    } else {
      const count = entries.filter((e) => compareSemver(e.version, lastRead) > 0).length;
      setUnreadCount(count);
    }
  }, []);

  const markAsRead = () => {
    const latest = getLatestVersion(changelogData as ChangelogEntry[]);
    if (latest !== "0.0.0") {
      localStorage.setItem(CHANGELOG_KEY, latest);
      setUnreadCount(0);
    }
  };

  return { unreadCount, markAsRead };
}

interface ChangelogModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRead: () => void;
}

export function ChangelogModal({ open, onOpenChange, onRead }: ChangelogModalProps) {
  const entries = useMemo(() => {
    return [...(changelogData as ChangelogEntry[])].sort((a, b) => b.date.localeCompare(a.date));
  }, []);

  useEffect(() => {
    if (open) {
      onRead();
    }
  }, [open, onRead]);

  const formatDate = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleDateString("nb-NO", { year: "numeric", month: "long", day: "numeric" });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[80vh] flex flex-col" data-testid="modal-changelog">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold flex items-center gap-2">
            <Sparkles size={18} className="text-[#D4AF37]" />
            Hva er nytt
          </DialogTitle>
          <DialogDescription className="text-stone-500 text-sm">
            Siste oppdateringer og forbedringer
          </DialogDescription>
        </DialogHeader>
        <div className="flex-1 overflow-y-auto space-y-4 py-2 pr-1">
          {entries.map((entry) => (
            <div key={entry.version} className="border-l-2 border-[#D4AF37] pl-4 py-1" data-testid={`changelog-entry-${entry.version}`}>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-[10px] font-bold bg-[#D4AF37]/10 text-[#D4AF37] px-1.5 py-0.5 rounded">
                  v{entry.version}
                </span>
                <span className="text-[11px] text-stone-400">{formatDate(entry.date)}</span>
              </div>
              <h4 className="text-sm font-semibold text-stone-800">{entry.title}</h4>
              <p className="text-[12px] text-stone-500 leading-relaxed mt-0.5">{entry.description}</p>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
