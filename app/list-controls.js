"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import { Search, ChevronLeft, ChevronRight } from "lucide-react";
import { listHref, readList, pageSizes } from "../lib/list-view";

export function useListLocation(admin) {
  const read = () => readList(new URL(window.location.href), admin);
  // Workspace mounts after authentication, so the current browser URL is available.
  const [route, setRoute] = useState(read);
  const editing = useRef(false);
  const navigate = useCallback(
    (view, values = {}, replace = false) => {
      const href = listHref(view, values);
      if (href !== window.location.pathname + window.location.search) {
        window.history[replace ? "replaceState" : "pushState"](null, "", href);
        setRoute(readList(new URL(window.location.href), admin));
      }
    },
    [admin],
  );
  useEffect(() => {
    const restore = () => {
      editing.current = false;
      const current = readList(new URL(window.location.href), admin);
      // Also canonicalize the root alias and restricted Access links for viewers.
      const href = listHref(current.view, current.values);
      if (href !== window.location.pathname + window.location.search)
        window.history.replaceState(null, "", href);
      setRoute(current);
    };
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [admin]);
  function update(changes, replace = false) {
    navigate(route.view, { ...route.values, page: 1, ...changes }, replace);
  }
  function search(q) {
    update({ q }, editing.current);
    editing.current = true;
  }
  return {
    ...route,
    navigate,
    update,
    search,
    endSearch: () => {
      editing.current = false;
    },
  };
}

export function Toolbar({ route, filters }) {
  const { view, values, update, search, endSearch } = route;
  return (
    <div className="filters">
      <div className="search">
        <Search size={17} />
        <input
          type="search"
          aria-label={"Search " + view.toLowerCase()}
          placeholder={"Search " + view.toLowerCase() + "…"}
          value={values.q || ""}
          onChange={(e) => search(e.target.value)}
          onBlur={endSearch}
        />
      </div>
      {filters.map(({ key, label, all, options }) => (
        <select
          key={key}
          aria-label={label}
          value={values[key] || ""}
          onChange={(e) => update({ [key]: e.target.value })}
        >
          <option value="">{all}</option>
          {options.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
      ))}
    </div>
  );
}

export function Pager({ list, update }) {
  const { total, size, page, pages, offset, items } = list;
  return (
    <div className="pager" role="group" aria-label="Pagination">
      <span aria-live="polite">
        {total
          ? offset + 1 + "–" + (offset + items.length) + " of " + total
          : "0 results"}
      </span>
      <label>
        Per page{" "}
        <select
          aria-label="Results per page"
          value={size}
          onChange={(e) => update({ size: Number(e.target.value) })}
        >
          {pageSizes.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <div className="page-steps">
        <button
          className="secondary"
          aria-label="Previous page"
          disabled={page <= 1}
          onClick={() => update({ page: page - 1 })}
        >
          <ChevronLeft size={15} />
        </button>
        <span>
          Page {page} of {pages}
        </span>
        <button
          className="secondary"
          aria-label="Next page"
          disabled={page >= pages}
          onClick={() => update({ page: page + 1 })}
        >
          <ChevronRight size={15} />
        </button>
      </div>
    </div>
  );
}
