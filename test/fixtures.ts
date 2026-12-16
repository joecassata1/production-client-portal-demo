/** A small file that really is a PDF: the files service checks the first bytes match the type. */
export function pdfFile(name = "contract.pdf", size = 64): File {
  const bytes = new Uint8Array(size).fill(0x20);
  bytes.set(new TextEncoder().encode("%PDF-1.7\n"));
  return new File([bytes], name, { type: "application/pdf" });
}
