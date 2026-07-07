import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import { Settings2, Copy, Code2, ChevronDown, ChevronRight, Plus, X } from "lucide-react";

interface Props {
  dataset: string;
  cameras: string[];
}

function EditableKeyList({ label, keys, onSave }: {
  label: string; keys: string[]; onSave: (arr: string[]) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [newKey, setNewKey] = useState("");

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <p className="text-xs text-muted-foreground font-medium">{label}</p>
        <button onClick={() => setAdding(!adding)} className="text-xs text-primary hover:underline">
          {adding ? "取消" : <Plus className="w-3.5 h-3.5" />}
        </button>
      </div>
      <div className="flex flex-wrap gap-1">
        {keys.map((k) => (
          <Badge key={k} variant="secondary" className="text-xs gap-1 py-0.5">
            {k}
            <button onClick={() => onSave(keys.filter((x) => x !== k))}>
              <X className="w-3 h-3 hover:text-destructive" />
            </button>
          </Badge>
        ))}
      </div>
      {adding && (
        <div className="flex gap-1.5 mt-1">
          <input
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            placeholder="新 key"
            className="flex-1 bg-muted border rounded px-2 py-1 text-xs font-mono"
            onKeyDown={(e) => {
              if (e.key === "Enter" && newKey.trim()) {
                onSave([...keys, newKey.trim()]);
                setNewKey("");
                setAdding(false);
              }
            }}
          />
        </div>
      )}
    </div>
  );
}

export function DatasetConfigDialog({ dataset, cameras }: Props) {
  const [open, setOpen] = useState(false);
  const [config, setConfig] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(false);
  const [jsonMode, setJsonMode] = useState(false);
  const [jsonText, setJsonText] = useState("");
  const [importText, setImportText] = useState("");
  const [showImport, setShowImport] = useState(false);

  const load = async () => {
    setLoading(true);
    const r = await fetch(`/api/datasets/${encodeURIComponent(dataset)}/config`);
    const cfg = await r.json();
    setConfig(cfg);
    setJsonText(JSON.stringify(cfg, null, 2));
    setLoading(false);
    setShowImport(false);
  };

  useEffect(() => { if (open) load(); }, [open, dataset]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reload when crop is modified elsewhere (e.g., video overlay)
  useEffect(() => {
    const handler = () => { if (open) load(); };
    window.addEventListener("crop-updated", handler);
    return () => window.removeEventListener("crop-updated", handler);
  }, [open, dataset]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (partial: Record<string, any>) => {
    const newCfg = { ...config, ...partial };
    setConfig(newCfg);
    await fetch(`/api/datasets/${encodeURIComponent(dataset)}/config`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ config: newCfg }),
    });
  };

  const handleImport = async () => {
    if (!importText.trim()) return;
    await fetch(`/api/datasets/${encodeURIComponent(dataset)}/config/import`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: importText }),
    });
    setImportText("");
    load();
    // Dispatch event so annotator page reloads crop display
    window.dispatchEvent(new CustomEvent("crop-updated"));
  };

  const copyBlock = async () => {
    const r = await fetch(`/api/datasets/${encodeURIComponent(dataset)}/crop/hilserl/block`);
    const { text } = await r.json();
    if (!text) return;
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    } else {
      const ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      document.execCommand("copy"); document.body.removeChild(ta);
    }
  };

  const mapping: Record<string, string> = config.key_mapping || {};
  const crops: Record<string, number[]> = config.crops || {};

  return (
    <>
      <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setOpen(true)}>
        <Settings2 className="w-3.5 h-3.5 mr-1" />配置
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-sm">Dataset 配置 — {dataset}</DialogTitle>
            <DialogDescription className="text-xs">keys · crop · key_mapping</DialogDescription>
          </DialogHeader>

          {loading ? <div className="text-sm text-muted-foreground py-4 text-center">加载中...</div> : (
            <div className="space-y-5">
              {/* Toolbar */}
              <div className="flex gap-2 flex-wrap">
                <Button variant="outline" size="sm" className="text-xs h-7"
                  onClick={() => setShowImport(!showImport)}>
                  {showImport ? <ChevronDown className="w-3.5 h-3.5 mr-1" /> : <ChevronRight className="w-3.5 h-3.5 mr-1" />}
                  导入 hilserl
                </Button>
                <Button variant="outline" size="sm" className="text-xs h-7" onClick={copyBlock}>
                  <Copy className="w-3.5 h-3.5 mr-1" />导出 IMAGE_CROP
                </Button>
                <Button variant={jsonMode ? "default" : "outline"} size="sm" className="text-xs h-7"
                  onClick={() => setJsonMode(!jsonMode)}>
                  <Code2 className="w-3.5 h-3.5 mr-1" />JSON
                </Button>
              </div>

              {/* Import area — animated expand/collapse */}
              <div className={`grid transition-all duration-300 ease-out ${
                showImport ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
              }`}>
                <div className="overflow-hidden">
                  <div className="space-y-2 border rounded-lg p-3">
                    <p className="text-xs text-muted-foreground">
                      粘贴 hilserl 配置 (classifier_keys / image_keys / IMAGE_CROP)
                    </p>
                    <textarea value={importText} onChange={(e) => setImportText(e.target.value)}
                      className="w-full bg-muted border rounded p-2 text-xs font-mono" rows={8} />
                    <div className="flex gap-2 justify-end">
                      <Button variant="outline" size="sm" onClick={() => setShowImport(false)}>取消</Button>
                      <Button size="sm" onClick={handleImport}>导入</Button>
                    </div>
                  </div>
                </div>
              </div>

              <div className={`transition-all duration-300 ${jsonMode ? "opacity-100" : "opacity-0 absolute"}`}>
                {jsonMode && (
                  <textarea value={jsonText} onChange={(e) => setJsonText(e.target.value)}
                    className="w-full bg-muted border rounded p-2 text-xs font-mono" rows={15} />
                )}
              </div>
              <div className={`transition-all duration-300 ${!jsonMode ? "opacity-100" : "opacity-0 absolute"}`}>
                {!jsonMode && (
                <>
                  {/* classifier_keys — editable */}
                  <EditableKeyList
                    label="classifier_keys"
                    keys={config.classifier_keys || []}
                    onSave={(arr) => save({ classifier_keys: arr })}
                  />

                  {/* image_keys — editable */}
                  <EditableKeyList
                    label="image_keys"
                    keys={config.image_keys || []}
                    onSave={(arr) => save({ image_keys: arr })}
                  />

                  {/* Key mapping — dropdown select */}
                  <div className="space-y-2">
                    <p className="text-xs text-muted-foreground font-medium">key_mapping</p>
                    {cameras.map((cam) => {
                      return (
                        <div key={cam} className="flex items-center gap-2">
                          <span className="text-xs font-mono text-muted-foreground w-36 truncate">{cam}</span>
                          <span className="text-xs text-muted-foreground">→</span>
                          <select
                            value={mapping[cam] || cam}
                            onChange={(e) => save({ key_mapping: { ...mapping, [cam]: e.target.value } })}
                            className="flex-1 bg-muted border rounded px-2 py-1 text-xs font-mono"
                          >
                            {(config.classifier_keys || []).map((k: string) => (
                              <option key={k} value={k}>{k}</option>
                            ))}
                            {(config.image_keys || []).filter((k: string) => !(config.classifier_keys || []).includes(k)).map((k: string) => (
                              <option key={k} value={k}>{k}</option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>

                  {/* Crop editing */}
                  <div className="space-y-2">
                    <p className="text-xs text-muted-foreground font-medium">crop ([y1, y2, x1, x2])</p>
                    {cameras.map((cam) => {
                      const c = crops[cam] || [0, 0, 0, 0];
                      const exportKey = mapping[cam] || cam;
                      const hasCrop = c[2] < c[3];
                      return (
                        <div key={cam} className="border rounded-lg p-2.5 space-y-2">
                          <div className="flex items-center gap-2">
                            <Badge variant="outline" className="text-xs">{cam}</Badge>
                            <span className="text-xs text-muted-foreground">→</span>
                            <span className="text-xs font-mono">{exportKey}</span>
                            {hasCrop ? (
                              <Badge variant="outline" className="text-xs border-lime-400/40 text-lime-400 ml-auto">
                                {c[3]-c[2]}×{c[1]-c[0]}
                              </Badge>
                            ) : (
                              <span className="text-xs text-muted-foreground/40 ml-auto">未裁剪</span>
                            )}
                          </div>
                          {hasCrop && (
                            <div className="grid grid-cols-4 gap-2">
                              {(["y1", "y2", "x1", "x2"] as const).map((f, i) => (
                                <div key={f} className="flex items-center gap-1.5">
                                  <span className="text-xs text-muted-foreground w-4">{f}</span>
                                  <input
                                    type="number"
                                    value={c[i]}
                                    onChange={(e) => {
                                      const nc = [...c];
                                      nc[i] = +e.target.value;
                                      save({ crops: { ...crops, [cam]: nc } });
                                    }}
                                    className="w-full text-xs font-mono bg-muted border rounded px-2 py-1"
                                  />
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
