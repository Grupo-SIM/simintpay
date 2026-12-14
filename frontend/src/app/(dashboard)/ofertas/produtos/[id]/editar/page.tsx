import { ProductFormRoute } from '../../../components/ProductFormRoute';

export default async function EditarProdutoPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ProductFormRoute editId={id} />;
}
