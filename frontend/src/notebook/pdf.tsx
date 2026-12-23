import { Document, Image, Page, pdf, StyleSheet, Text, View } from "@react-pdf/renderer";

import type { Notebook } from "../api/notebooks";
import { PdfMarkdown, toLatin1 } from "../export/PdfMarkdown";
import { SECTIONS, sortReferences } from "./structure";

const CM = 28.35;
const styles = StyleSheet.create({
  // Margens usuais em trabalhos acadêmicos no Brasil.
  page: {
    paddingTop: 3 * CM,
    paddingLeft: 3 * CM,
    paddingRight: 2 * CM,
    paddingBottom: 2 * CM,
    fontFamily: "Helvetica",
    fontSize: 11,
    lineHeight: 1.5,
  },
  title: { fontFamily: "Helvetica-Bold", fontSize: 14, textAlign: "center", marginBottom: 8 },
  author: { textAlign: "center", marginBottom: 18 },
  heading: { fontFamily: "Helvetica-Bold", fontSize: 12, marginTop: 12, marginBottom: 6 },
  caption: { fontSize: 9, textAlign: "center", marginTop: 4, marginBottom: 12 },
  number: { position: "absolute", top: 1.8 * CM, right: 2 * CM, fontSize: 9 },
});

export function NotebookDocument({ notebook, images }: { notebook: Notebook; images: string[] }) {
  const { title, author, content } = notebook;
  let number = 0;
  return (
    <Document title={title} author={author.name} language="pt-BR">
      <Page size="A4" style={styles.page}>
        <Text style={styles.number} fixed render={({ pageNumber }) => String(pageNumber)} />
        <Text style={styles.title}>{toLatin1(title)}</Text>
        <Text style={styles.author}>{toLatin1(author.name)}</Text>
        {SECTIONS.map(({ id, title: name }) => {
          const text = content.sections[id]?.trim();
          const figures = id === "results" ? content.figures : [];
          if (!text && figures.length === 0) return null;
          const numbered = id !== "abstract" && id !== "keywords";
          if (numbered) number += 1;
          return (
            <View key={id}>
              <Text style={styles.heading} minPresenceAhead={40}>
                {numbered ? `${number} ${name}` : name}
              </Text>
              {text && <PdfMarkdown source={text} />}
              {figures.map(({ graph_id, caption }, i) => {
                const image = images[i];
                return image ? (
                  <View key={graph_id} wrap={false}>
                    <Image src={image} style={{ width: "85%", alignSelf: "center" }} />
                    <Text style={styles.caption}>
                      {toLatin1(`Figura ${i + 1}: ${caption || "gráfico do autor"}`)}
                    </Text>
                  </View>
                ) : null;
              })}
            </View>
          );
        })}
        {content.references.length > 0 && (
          <View>
            <Text style={styles.heading} minPresenceAhead={40}>
              Referências
            </Text>
            {sortReferences(content.references).map((reference) => (
              <PdfMarkdown key={reference} source={reference} />
            ))}
          </View>
        )}
      </Page>
    </Document>
  );
}

export const notebookToPdf = (notebook: Notebook, images: string[]): Promise<Blob> =>
  pdf(<NotebookDocument notebook={notebook} images={images} />).toBlob();
