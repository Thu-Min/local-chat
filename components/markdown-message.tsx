'use client';

import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

type MarkdownMessageProps = {
  content: string;
};

function CodeBlock({ code, language }: { code: string; language: string }) {
  const [copied, setCopied] = useState(false);

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-md border border-slate-700 bg-slate-950">
      <div className="flex items-center justify-between border-b border-slate-700 px-3 py-2 text-xs text-slate-300">
        <span>{language || 'code'}</span>
        <button
          type="button"
          onClick={onCopy}
          className="rounded border border-slate-600 px-2 py-1 text-xs hover:bg-slate-800"
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 text-sm text-slate-100">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function MarkdownMessage({ content }: MarkdownMessageProps) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        code(props) {
          const { inline, className, children } = props as {
            inline?: boolean;
            className?: string;
            children?: unknown;
          };
          const code = String(children).replace(/\n$/, '');
          const language = className?.replace('language-', '') ?? '';

          if (inline) {
            return (
              <code className="rounded bg-slate-200 px-1 py-0.5 text-sm text-slate-900">
                {children}
              </code>
            );
          }

          return <CodeBlock code={code} language={language} />;
        },
        p({ children }) {
          return <p className="mb-2 last:mb-0">{children}</p>;
        },
        ul({ children }) {
          return <ul className="mb-2 list-disc pl-5 last:mb-0">{children}</ul>;
        },
        ol({ children }) {
          return <ol className="mb-2 list-decimal pl-5 last:mb-0">{children}</ol>;
        }
      }}
    >
      {content}
    </ReactMarkdown>
  );
}
