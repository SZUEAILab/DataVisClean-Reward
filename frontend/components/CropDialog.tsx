import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Crop } from "lucide-react";

interface Props {
  dataset: string;
}

export function CropDialog({ dataset }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!open || loaded) return;
    fetch(`/api/datasets/${encodeURIComponent(dataset)}/crop/hilserl`)
      .then((r) => r.json())
      .then((data) => {
        const lines = Object.entries(data).map(([k, v]) => `    "${k}": ${v},`);
        setText(lines.length > 0 ? "IMAGE_CROP = {\n" + lines.join("\n") + "\n}" : "");
        setLoaded(true);
      });
  }, [open, dataset, loaded]);

  const handleImport = async () => {
    try {
      const match = text.match(/IMAGE_CROP\s*=\s*\{([\s\S]+)\}/);
      const body = match ? match[1] : text;
      const parsed: Record<string, string> = {};
      const pairs = body.matchAll(/"(\w+)"\s*:\s*(?:lambda\s+img\s*:\s*)?img\[[\d:]+\s*,\s*[\d:]+\]/g);
      for (const m of pairs) {
        const key = m[1];
        const expr = m[0].replace(/^"[^"]+"\s*:\s*/, "").trim();
        parsed[key] = expr;
      }
      if (Object.keys(parsed).length === 0) throw new Error("No entries");
      await fetch(`/api/datasets/${encodeURIComponent(dataset)}/crop/hilserl`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed),
      });
      setOpen(false);
    } catch { alert("解析失败"); }
  };

  return (
    <>
      <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => { setLoaded(false); setOpen(true); }}>
        <Crop className="w-3 h-3 mr-1" />Crop
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm">Crop 配置 (hilserl 格式)</DialogTitle>
          </DialogHeader>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="w-full bg-muted border rounded p-2 text-xs font-mono"
            rows={6}
            placeholder='IMAGE_CROP = {
    "wrist1_classifier": lambda img: img[221:533, 536:859],
    "side1_classifier": lambda img: img[267:364, 660:727]
}'
          />
          <div className="flex gap-2 justify-end">
            <Button variant="outline" size="sm" onClick={() => setOpen(false)}>关闭</Button>
            <Button size="sm" onClick={handleImport}>导入</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
