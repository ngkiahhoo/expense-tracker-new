"use client";

import { useEffect, useState } from "react";
import { Trash2, Upload, Pencil, Eye } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";

type ReceiptTemplate = {
  id: number;
  title: string;
  description: string;
  image_data_url: string | null;
};

async function compressImageToDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const maxWidth = 480;
  const scale = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.72);
}

export default function ReceiptTemplatesPanel() {
  const [templates, setTemplates] = useState<ReceiptTemplate[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [imageDataUrl, setImageDataUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [reading, setReading] = useState<ReceiptTemplate | null>(null);

  async function loadTemplates() {
    const { data, error: fetchErr } = await supabase
      .from("receipt_templates")
      .select("id, title, description, image_data_url")
      .order("id", { ascending: false });
    if (fetchErr) {
      setError(fetchErr.message);
      return;
    }
    setTemplates((data ?? []) as ReceiptTemplate[]);
  }

  useEffect(() => {
    void loadTemplates();
  }, []);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    try {
      const compressed = await compressImageToDataUrl(file);
      setImageDataUrl(compressed);
    } catch {
      setError("Failed to process image.");
    }
  }

  async function handleSave() {
    if (!description.trim()) {
      setError("Please enter a description.");
      return;
    }
    setSaving(true);
    setError("");
    const row = {
        title: title.trim() || "Receipt Template",
        description: description.trim(),
        image_data_url: imageDataUrl || null,
      };
    const result = editingId
      ? await supabase.from("receipt_templates").update(row).eq("id", editingId)
      : await supabase.from("receipt_templates").insert([row]);
    const insertErr = result.error;
    setSaving(false);
    if (insertErr) {
      setError(insertErr.message);
      return;
    }
    setTitle("");
    setDescription("");
    setImageDataUrl("");
    setEditingId(null);
    await loadTemplates();
  }

  async function handleDelete(id: number) {
    await supabase.from("receipt_templates").delete().eq("id", id);
    await loadTemplates();
  }

  return (
    <div className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <div>
        <h3 className="text-base font-semibold">AI Receipt Templates</h3>
        <p className="text-xs text-zinc-400">
          Upload sample receipts (e.g. SPayLater, Grab) with instructions for Gemini.
        </p>
      </div>

      <div className="space-y-3">
        <Input
          placeholder="Title (e.g. Shopee SPayLater)"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <textarea
          className="w-full rounded-xl border border-white/10 bg-black/30 p-3 text-sm text-white placeholder:text-zinc-500 focus:border-white/30 focus:outline-none"
          rows={3}
          placeholder="Description for Gemini (e.g. This is Shopee SPayLater. Match each month's Due Date and update its amount.)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-white/20 bg-black/20 px-4 py-3 text-sm text-zinc-300 hover:border-white/40">
          <Upload className="size-4" />
          <span>{imageDataUrl ? "Image selected (click to change)" : "Upload sample screenshot"}</span>
          <input type="file" accept="image/*" className="hidden" onChange={(e) => void handleFileChange(e)} />
        </label>
        {imageDataUrl && (
          <img
            src={imageDataUrl}
            alt="Preview"
            className="max-h-40 rounded-xl border border-white/10 object-contain"
          />
        )}
        {error && <p className="text-xs text-rose-400">{error}</p>}
        <Button type="button" onClick={() => void handleSave()} disabled={saving} className="w-full">
          {saving ? "Saving..." : "Save Template"}
        </Button>
      </div>

      {templates.length > 0 && (
        <div className="space-y-2 border-t border-white/10 pt-3">
          {templates.map((tpl) => (
            <div
              key={tpl.id}
              className="flex items-start gap-3 rounded-xl border border-white/10 bg-black/30 p-3"
            >
              {tpl.image_data_url && (
                <img
                  src={tpl.image_data_url}
                  alt={tpl.title}
                  className="size-14 shrink-0 rounded-lg object-cover"
                />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-white">{tpl.title}</p>
                <p className="line-clamp-2 text-xs text-zinc-400">{tpl.description}</p>
              </div>
              <button
                type="button" onClick={() => setReading(tpl)} className="rounded-lg p-1.5 text-zinc-400 hover:text-white" aria-label="Read template"><Eye className="size-4" /></button>
              <button
                type="button" onClick={() => { setEditingId(tpl.id); setTitle(tpl.title); setDescription(tpl.description); setImageDataUrl(tpl.image_data_url || ""); }} className="rounded-lg p-1.5 text-zinc-400 hover:text-white" aria-label="Edit template"><Pencil className="size-4" /></button>
              <button
                onClick={() => void handleDelete(tpl.id)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-rose-500/20 hover:text-rose-400"
                aria-label="Delete template"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
        </div>
      )}
      {reading && <div className="rounded-xl border border-white/10 p-3"><p className="font-semibold">{reading.title}</p><p className="mt-2 text-sm text-zinc-300">{reading.description}</p>{reading.image_data_url && <img src={reading.image_data_url} alt={reading.title} className="mt-3 max-h-80 rounded-lg object-contain" />}<Button type="button" size="sm" className="mt-3" onClick={() => setReading(null)}>Close</Button></div>}
    </div>
  );
}
