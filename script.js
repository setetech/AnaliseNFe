const xmlInput = document.getElementById("xmlFiles");
const clearButton = document.getElementById("clearData");
const fileCountEl = document.getElementById("fileCount");
const productCountEl = document.getElementById("productCount");
const totalBalanceEl = document.getElementById("totalBalance");
const totalsTable = document.getElementById("totalsTable");
const searchInput = document.getElementById("searchInput");
const cfopTable = document.getElementById("cfopTable");
const canceledTable = document.getElementById("canceledTable");
const openProductSearch = document.getElementById("openProductSearch");
const closeProductSearch = document.getElementById("closeProductSearch");
const productSearchModal = document.getElementById("productSearchModal");
const productSearchInput = document.getElementById("productSearchInput");
const productSearchResults = document.getElementById("productSearchResults");
const selectedProductLabel = document.getElementById("selectedProductLabel");
const initialBalanceInput = document.getElementById("initialBalance");
const supplierEntriesInput = document.getElementById("supplierEntries");
const extractEntriesEl = document.getElementById("extractEntries");
const extractExitsEl = document.getElementById("extractExits");
const extractBalanceEl = document.getElementById("extractBalance");
const extractTable = document.getElementById("extractTable");
const fileListEl = document.getElementById("fileList");

const state = {
  files: [],
  products: new Map(),
  movements: [],
  canceledProducts: new Map(),
  canceledMovements: [],
  latestInfoByCode: new Map(),
  initialBalance: 0,
  supplierEntries: 0,
  selectedProductKey: "",
};

const entryPrefixes = new Set(["1", "2", "3"]);
const exitPrefixes = new Set(["5", "6", "7"]);

const parseNumber = (value) => {
  if (!value) return 0;
  const normalized = value.trim().replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isNaN(parsed) ? 0 : parsed;
};

const formatNumber = (value) => {
  if (value === null || value === undefined) return "0";
  return value.toString();
};

const formatDate = (value) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("pt-BR");
};

const getText = (parent, tagName) => {
  if (!parent) return "";
  const nodes = parent.getElementsByTagNameNS("*", tagName);
  if (!nodes || nodes.length === 0) return "";
  return nodes[0].textContent?.trim() ?? "";
};

const getInvoiceDate = (xmlDoc) => {
  const ideNodes = xmlDoc.getElementsByTagNameNS("*", "ide");
  if (!ideNodes || ideNodes.length === 0) return "";
  const ide = ideNodes[0];
  return getText(ide, "dhEmi") || getText(ide, "dEmi");
};

const getCfopType = (cfop) => {
  const prefix = (cfop || "").trim().charAt(0);
  if (entryPrefixes.has(prefix)) return "entrada";
  if (exitPrefixes.has(prefix)) return "saida";
  return "ignorar";
};

const addMovementToMap = (map, movement, collection) => {
  const productKey = movement.productKey;
  if (!map.has(productKey)) {
    map.set(productKey, {
      ...movement.productInfo,
      entries: 0,
      exits: 0,
      balance: 0,
      movements: [],
      _lastUpdated: movement.timestamp || 0,
    });
  }

  const product = map.get(productKey);
  product.movements.push(movement);
  if (collection) {
    collection.push(movement);
  }

  if ((movement.timestamp || 0) >= (product._lastUpdated || 0)) {
    product.description = movement.productInfo.description;
    product.ncm = movement.productInfo.ncm;
    product.unit = movement.productInfo.unit;
    product._lastUpdated = movement.timestamp || 0;
  }

  if (movement.type === "entrada") {
    product.entries += movement.quantity;
    product.balance += movement.quantity;
  } else if (movement.type === "saida") {
    product.exits += movement.quantity;
    product.balance -= movement.quantity;
  }
};

const parseXmlFile = async (file) => {
  const content = await file.text();
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(content, "application/xml");
  const errorNode = xmlDoc.querySelector("parsererror");
  if (errorNode) {
    throw new Error(`Arquivo ${file.name} inválido.`);
  }

  const isCanceled = file.name.trim().toUpperCase().startsWith("CANCELADO");

  const detNodes = xmlDoc.getElementsByTagNameNS("*", "det");
  const invoiceDate = getInvoiceDate(xmlDoc);
  const invoiceTimestamp = invoiceDate ? new Date(invoiceDate).getTime() : file.lastModified;

  Array.from(detNodes).forEach((det) => {
    const prodNodes = det.getElementsByTagNameNS("*", "prod");
    if (!prodNodes || prodNodes.length === 0) return;
    const prod = prodNodes[0];

    const cfop = getText(prod, "CFOP");
    const type = getCfopType(cfop);
    if (type === "ignorar") return;

    const code = getText(prod, "cProd");
    const description = getText(prod, "xProd");
    const ncm = getText(prod, "NCM");
    const unit = getText(prod, "uCom") || getText(prod, "uTrib");
    const quantity = parseNumber(getText(prod, "qCom") || getText(prod, "qTrib"));

    const productKey = (code || description || "-").trim();

    const movement = {
      type,
      cfop,
      quantity,
      fileName: file.name,
      date: invoiceDate,
      productInfo: { code, description, ncm, unit },
      productKey,
      timestamp: invoiceTimestamp || 0,
    };

    if (!state.latestInfoByCode.has(productKey)) {
      state.latestInfoByCode.set(productKey, { ...movement.productInfo, timestamp: movement.timestamp });
    } else {
      const latest = state.latestInfoByCode.get(productKey);
      if ((movement.timestamp || 0) >= (latest.timestamp || 0)) {
        state.latestInfoByCode.set(productKey, { ...movement.productInfo, timestamp: movement.timestamp });
      }
    }

    if (isCanceled) {
      addMovementToMap(state.canceledProducts, movement, state.canceledMovements);
    } else {
      addMovementToMap(state.products, movement, state.movements);
    }
  });
};

const updateSummary = () => {
  const productValues = Array.from(state.products.values());
  const totalBalance = productValues.reduce((sum, item) => sum + item.balance, 0);
  fileCountEl.textContent = state.files.length.toString();
  productCountEl.textContent = productValues.length.toString();
  totalBalanceEl.textContent = formatNumber(totalBalance);
};

const renderFiles = () => {
  fileListEl.innerHTML = "";
  if (state.files.length === 0) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "Nenhum arquivo carregado.";
    fileListEl.appendChild(li);
    return;
  }

  state.files.forEach((fileName) => {
    const li = document.createElement("li");
    li.textContent = fileName;
    fileListEl.appendChild(li);
  });
};

const renderTotals = () => {
  const filter = (searchInput.value || "").toLowerCase();
  const products = Array.from(state.products.values())
    .filter((product) => {
      const haystack = `${product.code} ${product.description}`.toLowerCase();
      return haystack.includes(filter);
    })
    .sort((a, b) => a.description.localeCompare(b.description));

  totalsTable.innerHTML = "";

  if (products.length === 0) {
    const row = document.createElement("tr");
    row.innerHTML = '<td colspan="7" class="empty">Nenhum dado encontrado.</td>';
    totalsTable.appendChild(row);
    return;
  }

  products.forEach((product) => {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${product.code || "-"}</td>
      <td>${product.description || "-"}</td>
      <td>${product.ncm || "-"}</td>
      <td>${product.unit || "-"}</td>
      <td class="right">${formatNumber(product.entries)}</td>
      <td class="right">${formatNumber(product.exits)}</td>
      <td class="right">${formatNumber(product.balance)}</td>
    `;
    totalsTable.appendChild(row);
  });
};

const renderCanceledTotals = () => {
  const products = Array.from(state.canceledProducts.values()).sort((a, b) =>
    a.description.localeCompare(b.description)
  );

  canceledTable.innerHTML = "";

  if (products.length === 0) {
    const row = document.createElement("tr");
    row.innerHTML = '<td colspan="7" class="empty">Nenhum dado carregado.</td>';
    canceledTable.appendChild(row);
    return;
  }

  products.forEach((product) => {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${product.code || "-"}</td>
      <td>${product.description || "-"}</td>
      <td>${product.ncm || "-"}</td>
      <td>${product.unit || "-"}</td>
      <td class="right">${formatNumber(product.entries)}</td>
      <td class="right">${formatNumber(product.exits)}</td>
      <td class="right">${formatNumber(product.balance)}</td>
    `;
    canceledTable.appendChild(row);
  });
};

const renderCfopTotals = () => {
  const totals = new Map();

  state.movements.forEach((movement) => {
    const cfop = movement.cfop || "-";
    if (!totals.has(cfop)) {
      totals.set(cfop, { entries: 0, exits: 0, balance: 0, count: 0 });
    }
    const item = totals.get(cfop);
    item.count += 1;
    if (movement.type === "entrada") {
      item.entries += movement.quantity;
      item.balance += movement.quantity;
    } else if (movement.type === "saida") {
      item.exits += movement.quantity;
      item.balance -= movement.quantity;
    }
  });

  const rows = Array.from(totals.entries()).sort((a, b) =>
    a[0].localeCompare(b[0])
  );

  cfopTable.innerHTML = "";

  if (rows.length === 0) {
    const row = document.createElement("tr");
    row.innerHTML = '<td colspan="5" class="empty">Nenhum dado carregado.</td>';
    cfopTable.appendChild(row);
    return;
  }

  rows.forEach(([cfop, totalsRow]) => {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${cfop}</td>
      <td class="right">${formatNumber(totalsRow.count)}</td>
      <td class="right">${formatNumber(totalsRow.entries)}</td>
      <td class="right">${formatNumber(totalsRow.exits)}</td>
      <td class="right">${formatNumber(totalsRow.balance)}</td>
    `;
    cfopTable.appendChild(row);
  });
};

const renderProductSearchResults = () => {
  const allKeys = new Set([
    ...Array.from(state.products.keys()),
    ...Array.from(state.canceledProducts.keys()),
  ]);

  const options = Array.from(allKeys)
    .map((key) => {
      const info = state.latestInfoByCode.get(key) || {};
      return {
        value: key,
        label: `${info.code || key || "-"} - ${info.description || "-"}`,
        description: info.description || "-",
      };
    })
    .sort((a, b) => a.description.localeCompare(b.description));

  const term = (productSearchInput.value || "").toLowerCase();
  const filtered = options.filter((opt) => opt.label.toLowerCase().includes(term));

  productSearchResults.innerHTML = "";
  if (filtered.length === 0) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "Nenhum produto encontrado.";
    productSearchResults.appendChild(li);
    return;
  }

  filtered.forEach((opt) => {
    const li = document.createElement("li");
    li.textContent = opt.label;
    li.dataset.value = opt.value;
    li.addEventListener("click", () => {
      state.selectedProductKey = opt.value;
      selectedProductLabel.textContent = opt.label;
      closeModal();
      renderExtract();
    });
    productSearchResults.appendChild(li);
  });
};

const renderExtract = () => {
  const selectedKey = state.selectedProductKey;
  extractTable.innerHTML = "";

  if (!selectedKey || (!state.products.has(selectedKey) && !state.canceledProducts.has(selectedKey))) {
    extractEntriesEl.textContent = "0";
    extractExitsEl.textContent = "0";
    extractBalanceEl.textContent = "0";
    const row = document.createElement("tr");
    row.innerHTML = '<td colspan="6" class="empty">Selecione um produto para ver o extrato.</td>';
    extractTable.appendChild(row);
    return;
  }

  const product = state.products.get(selectedKey);
  const supplierEntries = state.supplierEntries || 0;
  extractEntriesEl.textContent = formatNumber((product?.entries || 0) + supplierEntries);
  extractExitsEl.textContent = formatNumber(product?.exits || 0);
  extractBalanceEl.textContent = formatNumber((product?.balance || 0) + supplierEntries + (state.initialBalance || 0));

  const activeMovements = product?.movements || [];
  const canceledMovements = state.canceledMovements.filter(
    (movement) => movement.productKey === selectedKey
  );
  const allMovements = [...activeMovements, ...canceledMovements];

  if (allMovements.length === 0) {
    const row = document.createElement("tr");
    row.innerHTML = '<td colspan="5" class="empty">Sem movimentos.</td>';
    extractTable.appendChild(row);
    return;
  }

  const ordered = allMovements.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  let runningBalance = (state.initialBalance || 0) + (state.supplierEntries || 0);

  ordered.forEach((movement) => {
    const row = document.createElement("tr");
    const isCanceled = state.canceledMovements.includes(movement);
    if (isCanceled) {
      row.classList.add("canceled-row");
    } else if (movement.type === "entrada") {
      row.classList.add("entry-row");
    }

    const entryValue = movement.type === "entrada" ? movement.quantity : 0;
    const exitValue = movement.type === "saida" ? movement.quantity : 0;
    if (!isCanceled) {
      runningBalance += entryValue;
      runningBalance -= exitValue;
    }

    row.innerHTML = `
      <td>${movement.fileName}</td>
      <td>${formatDate(movement.date)}</td>
      <td>${movement.cfop || "-"}</td>
      <td class="right">${formatNumber(entryValue)}</td>
      <td class="right">${formatNumber(exitValue)}</td>
      <td class="right">${formatNumber(runningBalance)}</td>
    `;
    extractTable.appendChild(row);
  });
};

const resetState = () => {
  state.files = [];
  state.products.clear();
  state.movements = [];
  state.canceledProducts.clear();
  state.canceledMovements = [];
  state.latestInfoByCode.clear();
  state.initialBalance = 0;
  state.supplierEntries = 0;
  state.selectedProductKey = "";
  xmlInput.value = "";
  initialBalanceInput.value = "0";
  supplierEntriesInput.value = "0";
  selectedProductLabel.textContent = "Nenhum produto selecionado";
  productSearchInput.value = "";
  updateSummary();
  renderFiles();
  renderTotals();
  renderCfopTotals();
  renderCanceledTotals();
  renderProductSearchResults();
  renderExtract();
};

xmlInput.addEventListener("change", async (event) => {
  const files = Array.from(event.target.files || []);
  if (files.length === 0) return;

  for (const file of files) {
    try {
      await parseXmlFile(file);
      state.files.push(file.name);
    } catch (error) {
      alert(error.message || "Erro ao processar o arquivo.");
    }
  }

  updateSummary();
  renderFiles();
  renderTotals();
  renderCfopTotals();
  renderCanceledTotals();
  renderProductSelect();
  renderExtract();
});

searchInput.addEventListener("input", () => {
  renderTotals();
});

initialBalanceInput.addEventListener("input", () => {
  state.initialBalance = parseNumber(initialBalanceInput.value);
  renderExtract();
});

supplierEntriesInput.addEventListener("input", () => {
  state.supplierEntries = parseNumber(supplierEntriesInput.value);
  renderExtract();
});

const openModal = () => {
  productSearchModal.classList.add("open");
  productSearchModal.setAttribute("aria-hidden", "false");
  renderProductSearchResults();
  productSearchInput.focus();
};

const closeModal = () => {
  productSearchModal.classList.remove("open");
  productSearchModal.setAttribute("aria-hidden", "true");
};

openProductSearch.addEventListener("click", () => {
  openModal();
});

closeProductSearch.addEventListener("click", () => {
  closeModal();
});

productSearchModal.addEventListener("click", (event) => {
  if (event.target === productSearchModal) {
    closeModal();
  }
});

productSearchInput.addEventListener("input", () => {
  renderProductSearchResults();
});

clearButton.addEventListener("click", () => {
  resetState();
});

const tabButtons = document.querySelectorAll(".tab");
const tabContents = {
  totalizados: document.getElementById("tab-totalizados"),
  cfop: document.getElementById("tab-cfop"),
  cancelados: document.getElementById("tab-cancelados"),
  extrato: document.getElementById("tab-extrato"),
  arquivos: document.getElementById("tab-arquivos"),
  ajuda: document.getElementById("tab-ajuda"),
};

tabButtons.forEach((button) => {
  button.addEventListener("click", () => {
    tabButtons.forEach((btn) => btn.classList.remove("active"));
    button.classList.add("active");
    Object.values(tabContents).forEach((section) => section.classList.remove("active"));
    const target = button.dataset.tab;
    tabContents[target].classList.add("active");
  });
});

resetState();
