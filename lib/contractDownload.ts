/**
 * Browser-side downloads of a typed contract. PDF prints real HTML with
 * @page rules through window.print(): no canvas PDF library, so č ć ž š đ
 * render with the system fonts without embedding.
 */

import { Packer } from "docx"
import { saveAs } from "file-saver"

import type { CaseLawAppendix, StoredContractDocument } from "./contractDocument"
import { buildCaseLawDocx, buildContractDocx, renderContractPrintHtml } from "./contractRender"

export function printContractPdf(stored: StoredContractDocument, pageTitle: string): void {
  const printWindow = window.open("", "_blank")
  if (!printWindow) return
  printWindow.document.open()
  printWindow.document.write(renderContractPrintHtml(stored, pageTitle))
  printWindow.document.close()
  printWindow.focus()
  // Let layout settle so the print preview has the fonts and the table.
  printWindow.setTimeout(() => printWindow.print(), 250)
}

export async function downloadContractDocx(stored: StoredContractDocument, baseName: string): Promise<void> {
  const blob = await Packer.toBlob(buildContractDocx(stored))
  saveAs(blob, `${baseName}.docx`)
}

export async function downloadCaseLawDocx(caseLaw: CaseLawAppendix, baseName: string): Promise<void> {
  saveAs(await Packer.toBlob(buildCaseLawDocx(caseLaw)), `${baseName}.docx`)
}
