"use client";

import React, { useState } from "react";
import {
  Activity,
  Trash2,
  Copy,
  Check,
  ChevronRight,
  Clock,
  ArrowUpRight,
  ArrowDownLeft,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { NetworkLogEntry } from "./types";

interface NetworkInspectorProps {
  logs: NetworkLogEntry[];
  onClearLogs: () => void;
}

export function NetworkInspector({
  logs,
  onClearLogs,
}: NetworkInspectorProps) {
  const [selectedLogId, setSelectedLogId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const selectedLog = logs.find((l) => l.id === selectedLogId) || logs[0] || null;

  const handleCopy = (text: string, key: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const getCurlCommand = (log: NetworkLogEntry) => {
    const jsonBody = JSON.stringify(log.requestBody, null, 2);
    return `curl -X ${log.method} "https://api.bonus24.kz${log.url}" \\\n  -H "Content-Type: application/json" \\\n  -H "x-api-key: b24_pos_secret_live_kazakhstan_2026" \\\n  -d '${jsonBody}'`;
  };

  const avgDuration =
    logs.length > 0
      ? Math.round(logs.reduce((acc, l) => acc + l.durationMs, 0) / logs.length)
      : 0;

  return (
    <Card className="border-border/60 shadow-xs flex flex-col h-full">
      <CardHeader className="pb-3 pt-4 px-4 flex-row items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-emerald-600" />
          <CardTitle className="text-base font-semibold">
            Инспектор сетевых пакетов 1С ↔ API
          </CardTitle>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-xs font-mono font-normal">
            SLA 1C &lt; 2000 мс (Факт: {avgDuration} мс)
          </Badge>
          {logs.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClearLogs}
              className="h-7 text-xs text-muted-foreground hover:text-destructive px-2"
            >
              <Trash2 className="h-3.5 w-3.5 mr-1" />
              Очистить
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="px-4 pb-4 flex-1 flex flex-col gap-3 min-h-[380px]">
        {logs.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 border border-dashed rounded-lg bg-muted/10 text-center text-xs text-muted-foreground">
            <Activity className="h-8 w-8 text-muted-foreground/50 mb-2" />
            <p className="font-medium text-foreground">Сетевых пакетов пока не зафиксировано</p>
            <p className="text-[11px] mt-1 max-w-sm">
              Все вызовы кассового протокола (расчет бонусов, проведение чека, закрытие смены) отображаются здесь в реальном времени.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 flex-1 min-h-0">
            {/* Список логов слева */}
            <div className="md:col-span-5 border rounded-lg overflow-hidden divide-y bg-background overflow-y-auto max-h-[380px]">
              {logs.map((entry) => {
                const isSelected = selectedLog?.id === entry.id;
                const isSuccess = entry.statusCode >= 200 && entry.statusCode < 300;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => setSelectedLogId(entry.id)}
                    className={`w-full text-left p-2.5 transition-colors flex items-center justify-between gap-2 text-xs ${
                      isSelected
                        ? "bg-emerald-50/70 dark:bg-emerald-950/30 font-medium"
                        : "hover:bg-accent/50"
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant="secondary"
                          className="text-[10px] py-0 px-1 font-mono font-bold"
                        >
                          {entry.method}
                        </Badge>
                        <span className="font-mono text-[11px] text-foreground truncate">
                          {entry.url.replace("/api/v1", "")}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                        <span className="flex items-center gap-0.5">
                          <Clock className="h-2.5 w-2.5" />
                          {entry.timestamp}
                        </span>
                        <span>•</span>
                        <span
                          className={`font-mono font-semibold ${
                            entry.durationMs > 1000
                              ? "text-amber-600"
                              : "text-emerald-600 dark:text-emerald-400"
                          }`}
                        >
                          {entry.durationMs} мс
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <Badge
                        variant={isSuccess ? "outline" : "destructive"}
                        className={`text-[10px] py-0 px-1 font-mono ${
                          isSuccess
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-400"
                            : ""
                        }`}
                      >
                        {entry.statusCode}
                      </Badge>
                      <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Детали выбранного пакета справа */}
            {selectedLog && (
              <div className="md:col-span-7 border rounded-lg p-3 bg-muted/10 space-y-2.5 overflow-y-auto max-h-[380px] text-xs">
                <div className="flex items-center justify-between pb-2 border-b border-border/60">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <Badge className="font-mono text-xs">{selectedLog.method}</Badge>
                      <span className="font-mono font-semibold text-foreground text-xs">
                        {selectedLog.url}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span>Статус: <strong>{selectedLog.statusCode}</strong></span>
                      <span>•</span>
                      <span>Отклик: <strong>{selectedLog.durationMs} мс</strong></span>
                      <span>•</span>
                      <span>Время: {selectedLog.timestamp}</span>
                    </div>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      handleCopy(getCurlCommand(selectedLog), `curl-${selectedLog.id}`)
                    }
                    className="h-7 text-[11px] gap-1 px-2 shrink-0"
                  >
                    {copiedKey === `curl-${selectedLog.id}` ? (
                      <Check className="h-3 w-3 text-emerald-600" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>cURL</span>
                  </Button>
                </div>

                {/* Request Payload */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <ArrowUpRight className="h-3 w-3 text-blue-500" />
                      Запрос (1С JSON Payload)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy(
                          JSON.stringify(selectedLog.requestBody, null, 2),
                          `req-${selectedLog.id}`,
                        )
                      }
                      className="hover:text-foreground text-[10px] text-muted-foreground flex items-center gap-1"
                    >
                      {copiedKey === `req-${selectedLog.id}` ? (
                        <Check className="h-2.5 w-2.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-2.5 w-2.5" />
                      )}
                      <span>Копировать</span>
                    </button>
                  </div>
                  <pre className="p-2.5 rounded bg-zinc-950 text-zinc-100 font-mono text-[11px] overflow-x-auto max-h-36 leading-tight">
                    {JSON.stringify(selectedLog.requestBody, null, 2)}
                  </pre>
                </div>

                {/* Response Payload */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <ArrowDownLeft className="h-3 w-3 text-emerald-500" />
                      Ответ шлюза Bonus24 (Response JSON)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy(
                          JSON.stringify(selectedLog.responseBody, null, 2),
                          `res-${selectedLog.id}`,
                        )
                      }
                      className="hover:text-foreground text-[10px] text-muted-foreground flex items-center gap-1"
                    >
                      {copiedKey === `res-${selectedLog.id}` ? (
                        <Check className="h-2.5 w-2.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-2.5 w-2.5" />
                      )}
                      <span>Копировать</span>
                    </button>
                  </div>
                  <pre className="p-2.5 rounded bg-zinc-950 text-zinc-100 font-mono text-[11px] overflow-x-auto max-h-36 leading-tight">
                    {JSON.stringify(selectedLog.responseBody, null, 2)}
                  </pre>
                </div>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
