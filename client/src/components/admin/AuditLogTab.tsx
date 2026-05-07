import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest, formatDateTime } from "@/lib/admin-utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChevronLeft, ChevronRight, Search, Filter, Clock, User, FileText, ShoppingCart, Settings, Tag, Trash2, PenLine, Eye, Upload, ToggleLeft } from "lucide-react";

import { useTranslation } from "react-i18next";
interface AuditLog {
  id: string;
  adminUser: string;
  action: string;
  entityType: string;
  entityId: string | null;
  details: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}

interface AuditLogResponse {
  logs: AuditLog[];
  total: number;
}

const ACTION_LABELS: Record<string, string> = {
  create: "Opprettet",
  update: "Oppdatert",
  delete: "Slettet",
  publish: "Publisert",
  unpublish: "Avpublisert",
  update_status: "Status endret",
  bulk_publish: "Massepublisering",
  bulk_archive: "Massearkivering",
  bulk_delete: "Massesletting",
};

const ENTITY_LABELS: Record<string, string> = {
  article: "Artikkel",
  category: "Kategori",
  user: "Bruker",
  order: "Ordre",
  settings: t("auditLogTab:innstillinger"),
  template: "Mal",
  redirect: "Redirect",
  media: "Media",
  webhook: "Webhook",
  api_key: t("auditLogTab:aPINoekkel"),
  site: "Side",
};

const ACTION_ICONS: Record<string, typeof FileText> = {
  create: Upload,
  update: PenLine,
  delete: Trash2,
  publish: Eye,
  unpublish: ToggleLeft,
  update_status: Settings,
  bulk_publish: Eye,
};

const ENTITY_ICONS: Record<string, typeof FileText> = {
  article: FileText,
  category: Tag,
  user: User,
  order: ShoppingCart,
  settings: Settings,
};

function getActionColor(action: string): string {
  if (action.includes("delete")) return "text-stone-500 bg-stone-50";
  if (action.includes("create")) return "text-[#D4AF37] bg-stone-50";
  if (action.includes("publish")) return "text-stone-600 bg-stone-50";
  return "text-stone-500 bg-stone-50";
}

const PAGE_SIZE = 25;

export function AuditLogTab() {
  const [actionFilter, setActionFilter] = useState<string>("");
  const [entityFilter, setEntityFilter] = useState<string>("");
  const [page, setPage] = useState(0);

  const queryParams = new URLSearchParams();
  if (actionFilter) queryParams.set("action", actionFilter);
  if (entityFilter) queryParams.set("entityType", entityFilter);
  queryParams.set("limit", String(PAGE_SIZE));
  queryParams.set("offset", String(page * PAGE_SIZE));

  const { data, isLoading } = useQuery<AuditLogResponse>({
    queryKey: ["audit-logs", actionFilter, entityFilter, page],
    queryFn: () => apiRequest<AuditLogResponse>(`/api/admin/audit-logs?${queryParams.toString()}`),
    refetchInterval: 30000,
  });

  const logs = data?.logs || [];
  const total = data?.total || 0;
  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <div data-testid="panel-audit-log" className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-stone-900" data-testid="text-audit-title">Aktivitetslogg</h2>
          <p className="text-sm text-stone-500">{total} hendelser registrert</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 items-center">
        <Select value={actionFilter} onValueChange={(v) => { setActionFilter(v === "all" ? "" : v); setPage(0); }}>
          <SelectTrigger className="w-[180px]" data-testid="select-action-filter">
            <Filter size={14} className="mr-2 text-stone-400" />
            <SelectValue placeholder="Alle handlinger" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Alle handlinger</SelectItem>
            <SelectItem value="create">Opprettet</SelectItem>
            <SelectItem value="update">Oppdatert</SelectItem>
            <SelectItem value="delete">Slettet</SelectItem>
            <SelectItem value="publish">Publisert</SelectItem>
            <SelectItem value="update_status">Status endret</SelectItem>
            <SelectItem value="bulk_publish">Massepublisering</SelectItem>
          </SelectContent>
        </Select>

        <Select value={entityFilter} onValueChange={(v) => { setEntityFilter(v === "all" ? "" : v); setPage(0); }}>
          <SelectTrigger className="w-[180px]" data-testid="select-entity-filter">
            <Tag size={14} className="mr-2 text-stone-400" />
            <SelectValue placeholder="Alle typer" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Alle typer</SelectItem>
            <SelectItem value="article">Artikkel</SelectItem>
            <SelectItem value="category">Kategori</SelectItem>
            <SelectItem value="user">Bruker</SelectItem>
            <SelectItem value="order">Ordre</SelectItem>
            <SelectItem value="settings">{t("auditLogTab:innstillinger")}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="bg-white border border-stone-200 overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-stone-400">Laster aktivitetslogg...</div>
        ) : logs.length === 0 ? (
          <div className="p-8 text-center text-stone-400">Ingen hendelser funnet</div>
        ) : (
          <div className="divide-y divide-stone-100">
            {logs.map((log) => {
              const ActionIcon = ACTION_ICONS[log.action] || Clock;
              const EntityIcon = ENTITY_ICONS[log.entityType] || FileText;
              const colorClass = getActionColor(log.action);
              const detailTitle = (log.details as any)?.title || (log.details as any)?.email || (log.details as any)?.name || "";

              return (
                <div key={log.id} className="flex items-start gap-3 px-4 py-3 hover:bg-stone-50 transition-colors" data-testid={`row-audit-${log.id}`}>
                  <div className={`mt-0.5 p-1.5 rounded-sm ${colorClass}`}>
                    <ActionIcon size={14} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-xs font-medium px-1.5 py-0.5 rounded ${colorClass}`}>
                        {ACTION_LABELS[log.action] || log.action}
                      </span>
                      <span className="text-xs text-stone-400 flex items-center gap-1">
                        <EntityIcon size={12} />
                        {ENTITY_LABELS[log.entityType] || log.entityType}
                      </span>
                      {detailTitle && (
                        <span className="text-sm text-stone-700 font-medium truncate max-w-[300px]">
                          {detailTitle}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 mt-1 text-xs text-stone-400">
                      <span className="flex items-center gap-1">
                        <User size={10} />
                        {(log as any).adminUsername || log.adminUser.substring(0, 8) + "..."}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock size={10} />
                        {formatDateTime(log.createdAt)}
                      </span>
                      {log.ipAddress && (
                        <span>{log.ipAddress}</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between px-1">
          <span className="text-xs text-stone-500">
            Side {page + 1} av {totalPages}
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(p => Math.max(0, p - 1))}
              disabled={page === 0}
              data-testid="button-prev-page"
            >
              <ChevronLeft size={14} />
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1}
              data-testid="button-next-page"
            >
              <ChevronRight size={14} />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
