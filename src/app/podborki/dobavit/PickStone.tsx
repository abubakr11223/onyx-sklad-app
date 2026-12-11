"use client";

// «В подборку» без кода в ссылке: камень выбирают единым выбором камня,
// дальше — та же форма по ?code=<код вида>.
import { useRouter } from "next/navigation";
import StonePicker from "@/components/stone-picker/StonePicker";

export default function PickStone() {
  const router = useRouter();
  return (
    <StonePicker
      context="collection"
      level="type"
      inline
      autoFocus
      onPickType={(type) => {
        if (type.code) router.push(`/podborki/dobavit?code=${encodeURIComponent(type.code)}`);
      }}
    />
  );
}
