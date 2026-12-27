import { useState } from "react";
import { formatMoney } from "../api/client";
import { useProducts } from "../api/hooks";
import { isExcludedFromMenu, isValidDishOrGoods } from "../utils/product";

export function ProductsPage() {
  const [search, setSearch] = useState("");
  const [availability, setAvailability] = useState<"all" | "in" | "out">("all");
  const products = useProducts(search);
  // Заготовки и товары без цены не продаются, поэтому в фильтры меню не попадают
  const items = (products.data?.items ?? []).filter(
    (product) => availability === "all" || (isValidDishOrGoods(product) && isExcludedFromMenu(product) === (availability === "out"))
  );
  return (
    <section className="page-panel">
      <h1>Товары</h1>
      <input className="full-input" placeholder="Поиск по названию, артикулу или коду" value={search} onChange={(event) => setSearch(event.target.value)} />
      <div className="actions-row">
        <select className="menu-filter" value={availability} onChange={(event) => setAvailability(event.target.value as typeof availability)} aria-label="Наличие в меню">
          <option value="all">Все товары</option>
          <option value="in">В меню</option>
          <option value="out">Исключены из меню</option>
        </select>
        <span>Найдено: {items.length}</span>
      </div>
      <table className="data-table">
        <thead><tr><th>Название</th><th>Категория</th><th>Артикул</th><th>Код</th><th>Цена</th><th>Доступность</th></tr></thead>
        <tbody>
          {items.map((product) => (
            <tr key={product.id}>
              <td>{product.name}</td>
              <td>{product.groupName ?? "—"}</td>
              <td>{product.article ?? "—"}</td>
              <td>{product.code ?? "—"}</td>
              <td>{formatMoney(product.defaultSalePrice)}</td>
              <td>{!isValidDishOrGoods(product) ? "Не продаётся" : isExcludedFromMenu(product) ? <span className="menu-badge out">Исключено</span> : <span className="menu-badge in">В меню</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
