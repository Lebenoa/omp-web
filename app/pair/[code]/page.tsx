import { PairPhonePage } from "@/components/PairPhonePage";

export default async function PairPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <PairPhonePage code={code.toUpperCase()} />;
}