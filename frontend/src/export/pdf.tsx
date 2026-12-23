import { Document, Image, Page, pdf, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { ReactNode } from "react";

import type { DiagnosticRow } from "../lab/Diagnostics";
import { figureToPng } from "../lab/Plot";
import { COLORS } from "../theme";
import { PdfMarkdown, toLatin1 } from "./PdfMarkdown";
import { PdfMath } from "./PdfMath";
import type { Report } from "./report";

const styles = StyleSheet.create({
  page: { padding: 44, fontFamily: "Helvetica", fontSize: 10, color: COLORS.text, lineHeight: 1.4 },
  title: { fontFamily: "Helvetica-Bold", fontSize: 16, marginBottom: 12 },
  heading: {
    fontFamily: "Helvetica-Bold",
    fontSize: 11,
    borderBottom: `1 solid ${COLORS.border}`,
    paddingBottom: 3,
    marginTop: 12,
    marginBottom: 8,
  },
  row: { flexDirection: "row", borderBottom: `0.5 solid ${COLORS.border}`, paddingVertical: 2 },
  label: { width: 110, color: COLORS.muted },
  value: { flex: 1, fontFamily: "Courier" },
});

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View>
      <Text style={styles.heading} minPresenceAhead={40}>
        {title}
      </Text>
      {children}
    </View>
  );
}

const Rows = ({ rows }: { rows: DiagnosticRow[] }) =>
  rows.map(({ label, value }) => (
    <View key={label} style={styles.row} wrap={false}>
      <Text style={styles.label}>{toLatin1(label)}</Text>
      <Text style={styles.value}>{toLatin1(value)}</Text>
    </View>
  ));

export function ReportDocument({ report, chart }: { report: Report; chart: string }) {
  return (
    <Document title={report.title} creator="Verhulst Lab" language="pt-BR">
      <Page size="A4" style={styles.page}>
        <Text style={styles.title}>{toLatin1(report.title)}</Text>
        {report.statement.trim() && (
          <Section title="Enunciado">
            <PdfMarkdown source={report.statement} />
          </Section>
        )}
        <Section title="Equação">
          <PdfMath latex={report.latex} display fontSize={13} />
        </Section>
        {report.theory?.trim() && (
          <Section title="Teoria utilizada">
            <PdfMarkdown source={report.theory} />
          </Section>
        )}
        {report.steps.trim() && (
          <Section title="Resolução">
            <PdfMarkdown source={report.steps} />
          </Section>
        )}
        <Section title="Parâmetros">
          <Rows rows={report.parameters} />
        </Section>
        <View wrap={false}>
          <Section title="Gráfico">
            <Image src={chart} style={{ width: "100%" }} />
          </Section>
        </View>
        {report.diagnostics.length > 0 && (
          <Section title="Diagnóstico numérico">
            <Rows rows={report.diagnostics} />
          </Section>
        )}
      </Page>
    </Document>
  );
}

export async function reportToPdf(report: Report): Promise<Blob> {
  const chart = await figureToPng(report.figure, { width: 760, height: 430, scale: 3 });
  return pdf(<ReportDocument report={report} chart={chart} />).toBlob();
}
