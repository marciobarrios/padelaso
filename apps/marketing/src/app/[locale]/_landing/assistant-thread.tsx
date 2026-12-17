"use client";

import { useEffect, useRef, useState } from "react";
import { sleep, usePlaying } from "./use-playing";

type Message = { me: boolean; text: string };

/** How many messages show at rest: the question, the answer and the request. */
const AT_REST = 3;

type State = {
  /** Messages on screen, in order; the last one may still be arriving. */
  count: number;
  /** How much of the last message shows: characters of a question, words of an answer. */
  progress: number;
  /** The assistant is thinking: three dots before its answer. */
  thinking: boolean;
};

/**
 * A conversation with an AI assistant. On screen it plays out: the questions
 * are typed, the assistant thinks, then answers word by word, and finally
 * confirms today's match is logged.
 */
export function AssistantThread({ messages }: { messages: Message[] }) {
  const root = useRef<HTMLDivElement>(null);
  const playing = usePlaying(root);
  const rest: State = { count: AT_REST, progress: Infinity, thinking: false };
  const [state, setState] = useState<State>(rest);

  useEffect(() => {
    if (!playing) return;
    const controller = new AbortController();
    const { signal } = controller;

    async function loop() {
      for (;;) {
        await sleep(2400, signal);
        setState({ count: 0, progress: 0, thinking: false });
        await sleep(500, signal);
        for (let index = 0; index < messages.length; index++) {
          const { me, text } = messages[index];
          if (me) {
            setState({ count: index + 1, progress: 0, thinking: false });
            for (let chars = 1; chars <= text.length; chars++) {
              setState((current) => ({ ...current, progress: chars }));
              await sleep(28, signal);
            }
          } else {
            setState({ count: index, progress: 0, thinking: true });
            await sleep(900, signal);
            const words = text.split(" ").length;
            for (let shown = 1; shown <= words; shown++) {
              setState({ count: index + 1, progress: shown, thinking: false });
              await sleep(70, signal);
            }
          }
          await sleep(450, signal);
        }
        setState({ count: messages.length, progress: Infinity, thinking: false });
      }
    }

    loop().catch(() => {
      // Stopped: the picture left the screen.
    });
    return () => {
      controller.abort();
      setState({ count: AT_REST, progress: Infinity, thinking: false });
    };
  }, [playing, messages]);

  return (
    <div className="l-chat" ref={root} data-live={playing || undefined}>
      {messages.slice(0, state.count).map((message, index) => {
        const last = index === state.count - 1;
        let text = message.text;
        if (last && state.progress !== Infinity) {
          text = message.me ? text.slice(0, state.progress) : text.split(" ").slice(0, state.progress).join(" ");
        }
        return (
          <div className={`l-bubble ${message.me ? "l-bubble-me" : "l-bubble-ai"}`} key={index}>
            {text}
          </div>
        );
      })}
      {state.thinking && (
        <div className="l-bubble l-bubble-ai l-bubble-thinking">
          <i />
          <i />
          <i />
        </div>
      )}
    </div>
  );
}
