import { Plus } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { richTags } from "@/components/rich-text";

/** The questions, in the order they're shown. Each has a `q` and an `a`. */
export const faqKeys = [
  "what",
  "price",
  "booking",
  "official",
  "install",
  "accounts",
  "watch",
  "groups",
  "privacy",
  "assistants",
  "delete",
] as const;

const { app, privacy, assistants } = richTags;
/** Keeps a link's text and drops the link, for plain-text answers. */
const plain = (chunks: string) => chunks;

/**
 * What Padelaso is and isn't, as an accordion. One answer is open at a time
 * (`<details name>`), and it works without JavaScript.
 */
export async function Faq() {
  const t = await getTranslations("home.faq");

  return (
    <section className="l-section" id="preguntas" aria-labelledby="preguntas-title">
      <div className="l-wrap">
        <div className="l-section-head l-centered l-reveal">
          <h2 className="l-display l-faq-title" id="preguntas-title">
            {t.rich("title", { mark: (chunks) => <mark>{chunks}</mark> })}
          </h2>
          <p className="l-faq-lead">{t("lead")}</p>
        </div>
        <div className="l-faq-list">
          {faqKeys.map((key, index) => (
            <details className="l-faq-item l-reveal" name="faq" key={key} open={index === 0}>
              <summary>
                {t(`items.${key}.q`)}
                <span className="l-faq-icon" aria-hidden="true">
                  <Plus size={22} strokeWidth={3} />
                </span>
              </summary>
              <div className="l-faq-answer">
                <p>{t.rich(`items.${key}.a`, { app, privacy, assistants })}</p>
              </div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

/** The same questions for search engines, as schema.org FAQPage. */
export async function faqStructuredData() {
  const t = await getTranslations("home.faq");
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqKeys.map((key) => ({
      "@type": "Question",
      name: t(`items.${key}.q`),
      acceptedAnswer: {
        "@type": "Answer",
        text: t.markup(`items.${key}.a`, { app: plain, privacy: plain, assistants: plain }),
      },
    })),
  };
}
