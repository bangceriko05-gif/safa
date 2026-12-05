import AnkaLoadingIcon from "./AnkaLoadingIcon";

export default function AnkaLoader() {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-4 text-center" role="status" aria-label="Memuat ANKA">
      <AnkaLoadingIcon className="h-16 w-16 mb-3" aria-hidden="true" />
      <div className="text-2xl font-bold text-primary">ANKA</div>
    </div>
  );
}