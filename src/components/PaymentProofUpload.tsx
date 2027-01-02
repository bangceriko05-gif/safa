import AnkaLoadingIcon from "@/components/AnkaLoadingIcon";
import { useState, useRef, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Upload, X, Image as ImageIcon, } from "lucide-react";
import { cn } from "@/lib/utils";

interface PaymentProofUploadProps {
  value: string | null;
  onChange: (url: string | null) => void;
  required?: boolean | undefined;
  disabled?: boolean | undefined;
  label?: string | undefined;
  compact?: boolean | undefined;
}

export default function PaymentProofUpload({
  value,
  onChange,
  required = false,
  disabled = false,
  label = "Bukti Bayar",
  compact = false,
}: PaymentProofUploadProps) {
  const [uploading, setUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleUpload = async (file: File) => {
    if (!file) return;

    // Validate file type
    if (!file.type.startsWith("image/")) {
      toast.error("File harus berupa gambar (JPG, PNG, dll)");
      return;
    }

    // Validate file size (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Ukuran file maksimal 5MB");
      return;
    }

    setUploading(true);

    try {
      const fileExt = file.name.split(".").pop();
      const fileName = `${Date.now()}-${Math.random().toString(36).substring(2)}.${fileExt}`;
      const filePath = `${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from("payment-proofs")
        .upload(filePath, file);

      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from("payment-proofs")
        .getPublicUrl(filePath);

      onChange(publicUrl);
      toast.success("Bukti bayar berhasil diupload");
    } catch (error: any) {
      console.error("Error uploading file:", error);
      toast.error("Gagal mengupload file: " + error.message);
    } finally {
      setUploading(false);
    }
  };

  const handleRemove = async () => {
    if (!value) return;

    try {
      // Extract filename from URL
      const urlParts = value.split("/");
      const fileName = urlParts[urlParts.length - 1];

      await supabase.storage
        .from("payment-proofs")
        .remove([fileName]);

      onChange(null);
      toast.success("Bukti bayar berhasil dihapus");
    } catch (error: any) {
      console.error("Error removing file:", error);
      // Still remove from state even if delete fails
      onChange(null);
    }
  };

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled && !uploading) {
      setIsDragging(true);
    }
  }, [disabled, uploading]);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    if (disabled || uploading) return;

    const files = e.dataTransfer.files;
    if (files.length > 0) {
      handleUpload(files[0]!);
    }
  }, [disabled, uploading]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleUpload(file);
    }
    // Reset input so same file can be selected again
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handlePaste = useCallback((e: React.ClipboardEvent) => {
    if (disabled || uploading) return;

    const items = e.clipboardData.items;
    for (let i = 0; i < items.length; i++) {
      if (items[i]!.type.startsWith("image/")) {
        const file = items[i]!.getAsFile();
        if (file) {
          handleUpload(file);
          break;
        }
      }
    }
  }, [disabled, uploading]);

  return (
    <div className="space-y-2">
      <Label className={cn("flex items-center gap-1", compact && "text-xs")}>
        {label} {required && <span className="text-destructive">*</span>}
      </Label>

      {compact ? (
        <div className="flex items-center gap-2">
          {value ? (
            <>
              <a href={value} target="_blank" rel="noreferrer" className="shrink-0">
                <img src={value} alt="Bukti" className="h-8 w-8 object-cover rounded border" />
              </a>
              <span className="text-[11px] text-muted-foreground flex-1 truncate">Bukti terunggah</span>
              {!disabled && (
                <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={handleRemove}>
                  <X className="h-3.5 w-3.5" />
                </Button>
              )}
            </>
          ) : (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
                disabled={disabled || uploading}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs flex-1"
                onClick={() => !disabled && !uploading && fileInputRef.current?.click()}
                onPaste={handlePaste as any}
                disabled={disabled || uploading}
              >
                {uploading ? (
                  <><AnkaLoadingIcon className="h-3.5 w-3.5 mr-1.5" />Mengupload...</>
                ) : (
                  <><Upload className="h-3.5 w-3.5 mr-1.5" />Pilih / paste bukti bayar</>
                )}
              </Button>
            </>
          )}
        </div>
      ) : value ? (
        <div className="relative">
          <div className="border rounded-lg p-2 bg-muted/50">
            <div className="relative group">
              <a
                href={value}
                target="_blank"
                rel="noreferrer"
                title="Klik untuk melihat bukti bayar ukuran penuh"
                className="block cursor-zoom-in"
              >
                <img
                  src={value}
                  alt="Bukti bayar"
                  className="w-full h-40 object-contain rounded-md transition-opacity hover:opacity-90"
                />
              </a>
              {!disabled && (
                <Button
                  type="button"
                  variant="destructive"
                  size="icon"
                  className="absolute top-2 right-2 h-8 w-8 opacity-80 hover:opacity-100"
                  onClick={handleRemove}
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-2 text-center">
              Bukti bayar berhasil diupload — klik gambar untuk melihat ukuran penuh
            </p>
          </div>
        </div>
      ) : (
        <div
          className={cn(
            "border-2 border-dashed rounded-lg p-6 text-center transition-colors cursor-pointer",
            isDragging
              ? "border-primary bg-primary/5"
              : "border-muted-foreground/25 hover:border-primary/50",
            disabled && "opacity-50 cursor-not-allowed",
            uploading && "pointer-events-none"
          )}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onPaste={handlePaste}
          onClick={() => !disabled && !uploading && fileInputRef.current?.click()}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="hidden"
            disabled={disabled || uploading}
          />

          {uploading ? (
            <div className="flex flex-col items-center gap-2">
              <AnkaLoadingIcon className="h-10 w-10 text-primary" />
              <p className="text-sm text-muted-foreground">Mengupload...</p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <div className="p-3 rounded-full bg-muted">
                <ImageIcon className="h-8 w-8 text-muted-foreground" />
              </div>
              <div>
                <p className="text-sm font-medium">
                  Drag & drop foto bukti bayar
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Atau klik untuk pilih file • Ctrl+V untuk paste dari WhatsApp
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2"
                onClick={(e) => {
                  e.stopPropagation();
                  fileInputRef.current?.click();
                }}
              >
                <Upload className="h-4 w-4 mr-2" />
                Pilih File
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
