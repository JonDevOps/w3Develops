'use client';

import { Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';

export default function CliCommands({ title, label, commands }: {
  title: string;
  label: string;
  commands: string;
}) {
  const { toast } = useToast();

  async function copy() {
    try {
      await navigator.clipboard.writeText(commands);
      toast({ title: 'Commands copied' });
    } catch {
      toast({ title: 'Select the commands and copy them manually.' });
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        <Button type="button" size="sm" variant="outline" onClick={copy}>
          <Copy className="mr-2 size-4" aria-hidden="true" />
          {label}
        </Button>
      </div>
      <pre className="whitespace-pre-wrap rounded-md border bg-muted p-4 text-sm [overflow-wrap:anywhere]">
        <code>{commands}</code>
      </pre>
    </div>
  );
}
