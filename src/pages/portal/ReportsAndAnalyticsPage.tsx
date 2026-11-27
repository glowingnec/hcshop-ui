import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDownToLine,
  FileText,
  PanelLeft,
  Printer,
  RefreshCw,
  Send,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '../../context/AppContext';
import { OrderStatus } from '../../types/domain';
import {
  formatDate,
  formatDateTime,
  formatVND,
  ORDER_STATUS_META,
} from '../../utils/formatters';

type GranularityKey = 'Ngay' | 'Tuan' | 'Thang' | 'Nam';
type PrintReportType = 'tong-quan' | 'doanh-thu' | 'ban-chay' | 'ton-lau';

const GRANULARITY_LABELS: Record<GranularityKey, string> = {
  Ngay: 'Ngày',
  Tuan: 'Tuần',
  Thang: 'Tháng',
  Nam: 'Năm',
};

const PRINT_REPORT_OPTIONS: {
  id: PrintReportType;
  label: string;
  desc: string;
}[] = [
  {
    id: 'tong-quan',
    label: 'Báo cáo tổng quan',
    desc: 'Doanh thu, tổng đơn, hoàn thành, đã hủy, khách hàng mới và sản phẩm sắp hết hàng',
  },
  {
    id: 'doanh-thu',
    label: 'Báo cáo doanh thu theo kỳ',
    desc: 'Bảng doanh thu và số đơn hoàn thành theo đơn vị Ngày / Tuần / Tháng / Năm đang chọn',
  },
  {
    id: 'ban-chay',
    label: 'Báo cáo sản phẩm bán chạy',
    desc: 'Bảng xếp hạng Top N sản phẩm theo số lượng bán và doanh thu trong kỳ',
  },
  {
    id: 'ton-lau',
    label: 'Báo cáo hàng tồn kho lâu',
    desc: 'Danh sách sản phẩm chưa phát sinh bán từ 30 / 60 / 90 ngày trở lên',
  },
];

function computeDefault30DayRange(): { start: string; end: string } {
  const now = new Date();
  const start = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
  return {
    start: start.toISOString().slice(0, 10),
    end: now.toISOString().slice(0, 10),
  };
}

function getBucketKey(isoDate: string, granularity: GranularityKey): { key: string; label: string } {
  const d = new Date(isoDate);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');

  if (granularity === 'Ngay') {
    return { key: `${year}-${month}-${day}`, label: `${day}/${month}` };
  }
  if (granularity === 'Tuan') {
    const startOfYear = new Date(year, 0, 1);
    const diffDays = Math.floor((d.getTime() - startOfYear.getTime()) / (24 * 60 * 60 * 1000));
    const week = Math.floor((diffDays + startOfYear.getDay()) / 7) + 1;
    const wk = String(week).padStart(2, '0');
    return { key: `${year}-W${wk}`, label: `Tuần ${week}/${year}` };
  }
  if (granularity === 'Thang') {
    return { key: `${year}-${month}`, label: `Th${month}/${year}` };
  }
  return { key: `${year}`, label: `${year}` };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const ReportsAndAnalyticsPage: React.FC = () => {
  const { currentUser, users, categories, products, orders, stockHistories } = useApp();
  const navigate = useNavigate();

  const [granularity, setGranularity] = useState<GranularityKey>('Ngay');
  const [reportStartDate, setReportStartDate] = useState('');
  const [reportEndDate, setReportEndDate] = useState('');
  const [bestSellerCategoryId, setBestSellerCategoryId] = useState('ALL');
  const [topN, setTopN] = useState<5 | 10 | 20>(5);
  const [deadStockCategoryId, setDeadStockCategoryId] = useState('ALL');
  const [rightPanelMode, setRightPanelMode] = useState<'BEST_SELLERS' | 'STOCK'>('BEST_SELLERS');
  const [deadStockDays, setDeadStockDays] = useState<30 | 60 | 90>(30);

  // UC-62 Print Dialog state
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [printReportType, setPrintReportType] = useState<PrintReportType>('tong-quan');
  const [printError, setPrintError] = useState<string | null>(null);

  const dateRangeError =
    reportStartDate && reportEndDate && reportStartDate > reportEndDate
      ? 'Ngày bắt đầu không được lớn hơn ngày kết thúc.'
      : null;

  const activeProducts = useMemo(
    () => products.filter((p) => !p.isDeleted),
    [products]
  );

  const filteredOrders = useMemo(() => {
    if (dateRangeError) return [];
    const startMs = reportStartDate ? new Date(`${reportStartDate}T00:00:00`).getTime() : null;
    const endMs = reportEndDate ? new Date(`${reportEndDate}T23:59:59.999`).getTime() : null;
    return orders.filter((o) => {
      const t = new Date(o.createdAt).getTime();
      if (startMs !== null && t < startMs) return false;
      if (endMs !== null && t > endMs) return false;
      return true;
    });
  }, [orders, reportStartDate, reportEndDate, dateRangeError]);

  const completedOrders = useMemo(
    () => filteredOrders.filter((o) => o.status === 'HoanThanh'),
    [filteredOrders]
  );

  const orderStatusBreakdown: { status: OrderStatus; count: number }[] = useMemo(() => {
    const counts: Record<OrderStatus, number> = {
      ChoXacNhan: 0,
      DaXacNhan: 0,
      DangChuanBi: 0,
      DangGiao: 0,
      HoanThanh: 0,
      DaHuy: 0,
    };
    filteredOrders.forEach((o) => {
      counts[o.status] = (counts[o.status] || 0) + 1;
    });
    return (
      [
        'ChoXacNhan',
        'DaXacNhan',
        'DangChuanBi',
        'DangGiao',
        'HoanThanh',
        'DaHuy',
      ] as OrderStatus[]
    ).map((status) => ({ status, count: counts[status] }));
  }, [filteredOrders]);

  const totalRevenue = useMemo(
    () => completedOrders.reduce((sum, o) => sum + o.totalAmount, 0),
    [completedOrders]
  );

  const totalOrders = filteredOrders.length;
  const completedOrdersCount = completedOrders.length;

  const newCustomersCount = useMemo(() => {
    if (dateRangeError) return 0;
    const startMs = reportStartDate ? new Date(`${reportStartDate}T00:00:00`).getTime() : null;
    const endMs = reportEndDate ? new Date(`${reportEndDate}T23:59:59.999`).getTime() : null;
    return users.filter((u) => {
      if (u.role !== 'KhachHang') return false;
      const t = new Date(u.createdAt).getTime();
      if (startMs !== null && t < startMs) return false;
      if (endMs !== null && t > endMs) return false;
      return true;
    }).length;
  }, [users, reportStartDate, reportEndDate, dateRangeError]);

  const lowStockCount = useMemo(
    () => activeProducts.filter((p) => p.stock <= p.minStockThreshold).length,
    [activeProducts]
  );

  // UC-59: Revenue series grouped by granularity
  const revenueSeries = useMemo(() => {
    const bucketMap = new Map<string, { label: string; value: number; orders: number }>();
    completedOrders.forEach((o) => {
      const { key, label } = getBucketKey(o.createdAt, granularity);
      const existing = bucketMap.get(key);
      if (existing) {
        existing.value += o.totalAmount;
        existing.orders += 1;
      } else {
        bucketMap.set(key, { label, value: o.totalAmount, orders: 1 });
      }
    });
    return Array.from(bucketMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => v);
  }, [completedOrders, granularity]);

  const { maxRevenuePoint, minRevenuePoint } = useMemo(() => {
    if (revenueSeries.length === 0) {
      return { maxRevenuePoint: null, minRevenuePoint: null };
    }
    let maxPt = revenueSeries[0];
    let minPt = revenueSeries[0];
    for (const pt of revenueSeries) {
      if (pt.value > maxPt.value) maxPt = pt;
      if (pt.value < minPt.value) minPt = pt;
    }
    return { maxRevenuePoint: maxPt, minRevenuePoint: minPt };
  }, [revenueSeries]);

  // UC-60: Best-selling products
  const bestSellers = useMemo(() => {
    const stats = new Map<
      string,
      {
        sanPhamId: string;
        maSanPham: string;
        tenSanPham: string;
        soLuongBan: number;
        doanhThu: number;
      }
    >();

    completedOrders.forEach((o) => {
      o.items.forEach((item) => {
        const prod = products.find((p) => p.id === item.productId);
        if (
          bestSellerCategoryId !== 'ALL' &&
          prod?.categoryId !== bestSellerCategoryId
        ) {
          return;
        }
        const lineTotal = item.priceAtOrder * item.quantity;
        const cur = stats.get(item.productId);
        if (cur) {
          cur.soLuongBan += item.quantity;
          cur.doanhThu += lineTotal;
        } else {
          stats.set(item.productId, {
            sanPhamId: item.productId,
            maSanPham: prod?.code || item.productId,
            tenSanPham: prod?.name || item.productName,
            soLuongBan: item.quantity,
            doanhThu: lineTotal,
          });
        }
      });
    });

    return Array.from(stats.values())
      .sort((a, b) => b.soLuongBan - a.soLuongBan || b.doanhThu - a.doanhThu)
      .slice(0, topN)
      .map((item, idx) => ({ ...item, thuHang: idx + 1 }));
  }, [completedOrders, products, bestSellerCategoryId, topN]);

  // UC-61: Slow-moving / dead-stock products
  const deadStockItems = useMemo(() => {
    const nowMs = Date.now();
    return activeProducts
      .filter((p) => p.stock > 0)
      .filter((p) => deadStockCategoryId === 'ALL' || p.categoryId === deadStockCategoryId)
      .map((p) => {
        const refDate = p.lastSoldAt || p.createdAt;
        const daysIdle = Math.max(
          0,
          Math.floor((nowMs - new Date(refDate).getTime()) / (24 * 60 * 60 * 1000))
        );
        return {
          sanPhamId: p.id,
          maSanPham: p.code,
          tenSanPham: p.name,
          soLuongTon: p.stock,
          giaTriTon: p.stock * p.price,
          ngayBanGanNhat: p.lastSoldAt,
          soNgayTon: daysIdle,
        };
      })
      .filter((item) => item.soNgayTon >= deadStockDays)
      .sort((a, b) => b.soNgayTon - a.soNgayTon);
  }, [activeProducts, deadStockCategoryId, deadStockDays]);

  const topSeller = bestSellers[0];

  const reportPeriodLabel =
    reportStartDate || reportEndDate
      ? `${reportStartDate || '...'} → ${reportEndDate || '...'}`
      : 'Toàn bộ thời gian';

  // UC-62: Generate printable HTML report in browser
  const handlePrintReport = () => {
    if (dateRangeError) {
      setPrintError(dateRangeError);
      return;
    }
    setPrintError(null);

    const opt = PRINT_REPORT_OPTIONS.find((o) => o.id === printReportType)!;
    const printedAt = formatDateTime(new Date().toISOString());
    let bodyHtml = '';

    if (printReportType === 'tong-quan') {
      const statusRows = orderStatusBreakdown
        .map(
          (s) =>
            `<tr><td>${escapeHtml(ORDER_STATUS_META[s.status].label)}</td><td style="text-align:right;font-weight:600">${s.count}</td></tr>`
        )
        .join('');
      bodyHtml = `
        <div class="kpi-grid">
          <div class="kpi"><div class="label">Tổng doanh thu</div><div class="val">${escapeHtml(formatVND(totalRevenue))}</div></div>
          <div class="kpi"><div class="label">Tổng đơn hàng</div><div class="val">${totalOrders} (${completedOrdersCount} hoàn thành)</div></div>
          <div class="kpi"><div class="label">Khách hàng mới</div><div class="val">${newCustomersCount}</div></div>
          <div class="kpi"><div class="label">Sắp hết hàng</div><div class="val">${lowStockCount}</div></div>
        </div>
        <h3>Phân bổ trạng thái đơn hàng</h3>
        <table><thead><tr><th>Trạng thái</th><th style="text-align:right">Số lượng</th></tr></thead><tbody>${statusRows}</tbody></table>
      `;
    } else if (printReportType === 'doanh-thu') {
      const rows =
        revenueSeries.length === 0
          ? '<tr><td colspan="3" style="text-align:center;color:#71717a">Chưa có dữ liệu doanh thu trong kỳ chọn.</td></tr>'
          : revenueSeries
              .map(
                (pt) =>
                  `<tr><td>${escapeHtml(pt.label)}</td><td style="text-align:right">${pt.orders}</td><td style="text-align:right;font-weight:600">${escapeHtml(formatVND(pt.value))}</td></tr>`
              )
              .join('');
      bodyHtml = `
        <p><strong>Đơn vị nhóm:</strong> ${escapeHtml(GRANULARITY_LABELS[granularity])} · <strong>Tổng doanh thu:</strong> ${escapeHtml(formatVND(totalRevenue))}</p>
        <table><thead><tr><th>Mốc thời gian</th><th style="text-align:right">Số đơn hoàn thành</th><th style="text-align:right">Doanh thu</th></tr></thead><tbody>${rows}</tbody></table>
      `;
    } else if (printReportType === 'ban-chay') {
      const rows =
        bestSellers.length === 0
          ? '<tr><td colspan="5" style="text-align:center;color:#71717a">Chưa có dữ liệu sản phẩm bán chạy.</td></tr>'
          : bestSellers
              .map(
                (item) =>
                  `<tr><td>#${item.thuHang}</td><td>${escapeHtml(item.maSanPham)}</td><td>${escapeHtml(item.tenSanPham)}</td><td style="text-align:right">${item.soLuongBan}</td><td style="text-align:right;font-weight:600">${escapeHtml(formatVND(item.doanhThu))}</td></tr>`
              )
              .join('');
      bodyHtml = `
        <table><thead><tr><th>Hạng</th><th>Mã SP</th><th>Tên sản phẩm</th><th style="text-align:right">Đã bán</th><th style="text-align:right">Doanh thu</th></tr></thead><tbody>${rows}</tbody></table>
      `;
    } else {
      const rows =
        deadStockItems.length === 0
          ? `<tr><td colspan="5" style="text-align:center;color:#71717a">Không có sản phẩm tồn đọng từ ${deadStockDays} ngày trở lên.</td></tr>`
          : deadStockItems
              .map(
                (item) =>
                  `<tr><td>${escapeHtml(item.maSanPham)}</td><td>${escapeHtml(item.tenSanPham)}</td><td style="text-align:right">${item.soLuongTon}</td><td style="text-align:right">${escapeHtml(formatVND(item.giaTriTon))}</td><td style="text-align:right">${item.soNgayTon} ngày</td></tr>`
              )
              .join('');
      bodyHtml = `
        <table><thead><tr><th>Mã SP</th><th>Tên sản phẩm</th><th style="text-align:right">Tồn kho</th><th style="text-align:right">Giá trị tồn</th><th style="text-align:right">Số ngày chưa bán</th></tr></thead><tbody>${rows}</tbody></table>
      `;
    }

    const html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(opt.label)} - HCShop</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #18181b; padding: 32px; line-height: 1.5; }
    h1 { margin: 0 0 4px; font-size: 20px; }
    h3 { margin: 20px 0 8px; font-size: 14px; }
    .meta { font-size: 12px; color: #52525b; margin-bottom: 20px; border-bottom: 1px solid #e4e4e7; padding-bottom: 12px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin-bottom: 16px; }
    .kpi { border: 1px solid #e4e4e7; border-radius: 10px; padding: 12px; }
    .kpi .label { font-size: 11px; color: #71717a; }
    .kpi .val { font-size: 18px; font-weight: 700; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 8px; }
    th, td { border: 1px solid #e4e4e7; padding: 8px 10px; text-align: left; }
    th { background: #f4f4f5; font-weight: 600; }
  </style>
</head>
<body>
  <h1>HCShop — ${escapeHtml(opt.label)}</h1>
  <div class="meta">
    Kỳ báo cáo: <strong>${escapeHtml(reportPeriodLabel)}</strong> · Người lập: <strong>${escapeHtml(currentUser?.fullName || 'Quản lý')}</strong> · Thời điểm in: ${escapeHtml(printedAt)}
  </div>
  ${bodyHtml}
</body>
</html>`;

    const printWin = window.open('', '_blank', 'width=960,height=720');
    if (!printWin) {
      setPrintError(
        'Trình duyệt đang chặn cửa sổ bật lên (pop-up). Vui lòng cho phép pop-up rồi bấm In lại.'
      );
      return;
    }

    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
    printWin.focus();
    setTimeout(() => {
      printWin.print();
    }, 250);
    setShowPrintModal(false);
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Top Greeting & Quick Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <PanelLeft className="w-4 h-4 text-zinc-400" />
          <h1 className="text-base font-semibold text-zinc-900">
            Xin chào, {currentUser?.fullName || 'Quản lý'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/portal/orders')}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-zinc-200/60 hover:bg-zinc-200 text-xs font-medium text-zinc-700 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Đơn hàng</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/portal/inventory')}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-zinc-200/60 hover:bg-zinc-200 text-xs font-medium text-zinc-700 transition-colors"
          >
            <ArrowDownToLine className="w-3.5 h-3.5" />
            <span>Nhập kho</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPrintError(null);
              setShowPrintModal(true);
            }}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-white transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>In báo cáo</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-blue-50 hover:bg-blue-100 text-xs font-medium text-blue-600 transition-colors"
          >
            <Send className="w-3.5 h-3.5" />
            <span>HCShop</span>
          </button>
        </div>
      </div>

      {/* Custom Date Range Filter & 6-Status Order Breakdown */}
      <div className="bg-white rounded-2xl border border-zinc-200/70 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-zinc-700">Kỳ báo cáo:</span>
            <input
              type="date"
              value={reportStartDate}
              onChange={(e) => setReportStartDate(e.target.value)}
              aria-label="Từ ngày"
              className="h-8 px-3 rounded-full bg-[#f4f4f5] text-zinc-800 border border-transparent focus:border-zinc-300 focus:bg-white focus:outline-none"
            />
            <span className="text-zinc-400">–</span>
            <input
              type="date"
              value={reportEndDate}
              onChange={(e) => setReportEndDate(e.target.value)}
              aria-label="Đến ngày"
              className="h-8 px-3 rounded-full bg-[#f4f4f5] text-zinc-800 border border-transparent focus:border-zinc-300 focus:bg-white focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                const range = computeDefault30DayRange();
                setReportStartDate(range.start);
                setReportEndDate(range.end);
              }}
              className="h-8 px-3 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-700 font-medium"
            >
              30 ngày gần nhất
            </button>
            {(reportStartDate || reportEndDate) && (
              <button
                type="button"
                onClick={() => {
                  setReportStartDate('');
                  setReportEndDate('');
                }}
                className="h-8 px-3 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-600 font-medium"
              >
                Tất cả
              </button>
            )}
          </div>
          {dateRangeError && (
            <span className="text-xs text-rose-600 font-medium">{dateRangeError}</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-zinc-100">
          <span className="text-[11px] font-medium text-zinc-400 mr-1">
            Phân bổ trạng thái đơn:
          </span>
          {orderStatusBreakdown.map((item) => {
            const meta = ORDER_STATUS_META[item.status];
            return (
              <span
                key={item.status}
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${meta.badgeClass}`}
              >
                {meta.label}: {item.count}
              </span>
            );
          })}
        </div>
      </div>

      {/* 6 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <div className="bg-white rounded-2xl border border-zinc-200/70 p-4 flex flex-col justify-between min-h-[112px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-500">Tổng doanh thu</span>
            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 whitespace-nowrap shrink-0">
              Hoàn thành
            </span>
          </div>
          <div className="text-lg font-bold text-zinc-900 whitespace-nowrap">
            {formatVND(totalRevenue)}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-zinc-200/70 p-4 flex flex-col justify-between min-h-[112px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-500">Tổng đơn hàng</span>
            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-blue-50 text-blue-600 whitespace-nowrap shrink-0">
              {completedOrdersCount} hoàn thành
            </span>
          </div>
          <div className="text-2xl font-bold text-zinc-900 whitespace-nowrap">
            {totalOrders}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-zinc-200/70 p-4 flex flex-col justify-between min-h-[112px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-500">Khách hàng mới</span>
            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-600 whitespace-nowrap shrink-0">
              Tài khoản KH
            </span>
          </div>
          <div className="text-2xl font-bold text-zinc-900 whitespace-nowrap">
            {newCustomersCount}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-zinc-200/70 p-4 flex flex-col justify-between min-h-[112px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-500">Sắp hết hàng</span>
            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 whitespace-nowrap shrink-0">
              Cảnh báo tồn
            </span>
          </div>
          <div className="text-2xl font-bold text-amber-600 whitespace-nowrap">
            {lowStockCount}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-zinc-200/70 p-4 flex flex-col justify-between min-h-[112px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-500 truncate">
              Bán chạy · {topSeller?.maSanPham || 'N/A'}
            </span>
            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 whitespace-nowrap shrink-0">
              Đã bán
            </span>
          </div>
          <div className="text-2xl font-bold text-zinc-900 whitespace-nowrap">
            {topSeller?.soLuongBan || 0}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-zinc-200/70 p-4 flex flex-col justify-between min-h-[112px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-500">Danh mục hàng</span>
            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600 whitespace-nowrap shrink-0">
              Mặt hàng
            </span>
          </div>
          <div className="text-2xl font-bold text-zinc-900 whitespace-nowrap">
            {activeProducts.length}
          </div>
        </div>
      </div>

      {/* Middle Section: Revenue Chart (UC-59) + Right Ranking List (UC-60) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 Cols: Dynamic Revenue Chart Card */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-zinc-200/70 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-zinc-900">
              Biểu đồ doanh thu
            </span>
            <div className="flex items-center gap-1 bg-zinc-100 p-0.5 rounded-full text-xs">
              {(['Ngay', 'Tuan', 'Thang', 'Nam'] as GranularityKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setGranularity(key)}
                  className={`px-2.5 py-1 rounded-full font-medium transition-colors ${
                    granularity === key
                      ? 'bg-white text-blue-600 shadow-sm'
                      : 'text-zinc-500 hover:text-zinc-800'
                  }`}
                >
                  {GRANULARITY_LABELS[key]}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs text-zinc-400">Doanh thu lũy kế kỳ chọn</p>
              <p className="text-2xl font-semibold text-zinc-900 whitespace-nowrap">
                {formatVND(totalRevenue)}
              </p>
              <p className="text-xs text-zinc-500 font-medium">
                {completedOrdersCount} đơn hoàn thành · nhóm theo{' '}
                {GRANULARITY_LABELS[granularity].toLowerCase()}
              </p>
            </div>

            {maxRevenuePoint && minRevenuePoint && (
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <div className="px-3 py-1.5 rounded-xl bg-emerald-50/80 border border-emerald-200/60 text-emerald-800 flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>
                    Cao nhất: <strong>{formatVND(maxRevenuePoint.value)}</strong> (
                    {maxRevenuePoint.label})
                  </span>
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-amber-50/80 border border-amber-200/60 text-amber-800 flex items-center gap-1.5">
                  <TrendingDown className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>
                    Thấp nhất: <strong>{formatVND(minRevenuePoint.value)}</strong> (
                    {minRevenuePoint.label})
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="h-56 w-full pt-2">
            {revenueSeries.length === 0 ? (
              <div className="h-full rounded-xl bg-[#f8f9fa] border border-dashed border-zinc-200 flex items-center justify-center text-xs text-zinc-400 px-4 text-center">
                Chưa có đơn hàng hoàn thành trong kỳ báo cáo ({reportPeriodLabel}) để hiển thị biểu đồ.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={revenueSeries}>
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: '#a1a1aa' }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: '#a1a1aa' }}
                    tickFormatter={(v) =>
                      v >= 1000000 ? `${(v / 1000000).toFixed(1)}M` : `${Math.round(v / 1000)}k`
                    }
                    width={46}
                  />
                  <Tooltip
                    formatter={(val: number) => [formatVND(val), 'Doanh thu']}
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #e4e4e7',
                      fontSize: '12px',
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="value"
                    stroke="#0284c7"
                    strokeWidth={2}
                    dot={{ r: 4, fill: '#0284c7' }}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Right 5 Cols: Best Sellers (UC-60) / Stock Holdings */}
        <div className="lg:col-span-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-zinc-900">
                {rightPanelMode === 'BEST_SELLERS'
                  ? 'Sản phẩm bán chạy'
                  : 'Tồn kho nhanh'}
              </h3>
              <span className="text-xs text-zinc-400">
                {rightPanelMode === 'BEST_SELLERS'
                  ? bestSellers.length
                  : activeProducts.length}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {rightPanelMode === 'BEST_SELLERS' && (
                <>
                  <select
                    value={topN}
                    onChange={(e) => setTopN(Number(e.target.value) as 5 | 10 | 20)}
                    aria-label="Số lượng Top sản phẩm"
                    className="h-7 px-2.5 rounded-full bg-white border border-zinc-200/80 text-[11px] font-medium text-zinc-700 focus:outline-none"
                  >
                    <option value={5}>Top 5</option>
                    <option value={10}>Top 10</option>
                    <option value={20}>Top 20</option>
                  </select>
                  <select
                    value={bestSellerCategoryId}
                    onChange={(e) => setBestSellerCategoryId(e.target.value)}
                    aria-label="Lọc danh mục bán chạy"
                    className="h-7 px-2.5 rounded-full bg-white border border-zinc-200/80 text-[11px] font-medium text-zinc-700 focus:outline-none"
                  >
                    <option value="ALL">Mọi danh mục</option>
                    {categories
                      .filter((c) => !c.isDeleted)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </>
              )}

              <div className="flex items-center gap-1 bg-zinc-200/60 p-0.5 rounded-full text-[11px]">
                <button
                  type="button"
                  onClick={() => setRightPanelMode('BEST_SELLERS')}
                  className={`px-2.5 py-0.5 rounded-full font-medium ${
                    rightPanelMode === 'BEST_SELLERS'
                      ? 'bg-white text-zinc-900 shadow-sm'
                      : 'text-zinc-500'
                  }`}
                >
                  Bán chạy
                </button>
                <button
                  type="button"
                  onClick={() => setRightPanelMode('STOCK')}
                  className={`px-2.5 py-0.5 rounded-full font-medium ${
                    rightPanelMode === 'STOCK'
                      ? 'bg-white text-zinc-900 shadow-sm'
                      : 'text-zinc-500'
                  }`}
                >
                  Tồn kho
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
            {rightPanelMode === 'BEST_SELLERS' ? (
              bestSellers.length === 0 ? (
                <div className="p-6 text-center text-xs text-zinc-400 bg-white rounded-2xl border border-zinc-200/60">
                  Chưa có dữ liệu sản phẩm bán chạy trong kỳ chọn.
                </div>
              ) : (
                bestSellers.map((item, idx) => {
                  const colors = [
                    'from-amber-200 to-orange-400',
                    'from-sky-200 to-blue-500',
                    'from-zinc-200 to-zinc-500',
                    'from-yellow-200 to-amber-500',
                    'from-purple-200 to-indigo-500',
                  ];
                  return (
                    <div
                      key={item.sanPhamId}
                      className="flex items-center justify-between py-1.5 px-1"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-full bg-gradient-to-tr ${
                            colors[idx % colors.length]
                          } shrink-0 flex items-center justify-center text-[11px] font-bold text-zinc-900/80`}
                        >
                          #{item.thuHang || idx + 1}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-zinc-900 truncate">
                            {item.maSanPham}
                          </p>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {item.tenSanPham}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="text-xs font-semibold text-zinc-900">
                          {formatVND(item.doanhThu)}
                        </p>
                        <p className="text-[11px] font-medium text-emerald-600">
                          Đã bán: {item.soLuongBan}
                        </p>
                      </div>
                    </div>
                  );
                })
              )
            ) : (
              activeProducts.slice(0, 5).map((item, idx) => {
                const colors = [
                  'from-amber-200 to-orange-400',
                  'from-sky-200 to-blue-500',
                  'from-zinc-200 to-zinc-500',
                  'from-yellow-200 to-amber-500',
                  'from-purple-200 to-indigo-500',
                ];
                const isLow = item.stock <= item.minStockThreshold;

                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between py-1.5 px-1"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-full bg-gradient-to-tr ${
                          colors[idx % colors.length]
                        } shrink-0`}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-900 truncate">
                          {item.code}
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate">
                          {item.name}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-xs font-semibold text-zinc-900">
                        {formatVND(item.price)}
                      </p>
                      <p
                        className={`text-[11px] font-medium ${
                          isLow ? 'text-rose-500' : 'text-emerald-600'
                        }`}
                      >
                        {isLow ? `↓ Tồn: ${item.stock}` : `↑ Tồn: ${item.stock}`}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <button
            type="button"
            onClick={() => navigate('/portal/inventory')}
            className="w-full h-9 rounded-full bg-zinc-200/70 hover:bg-zinc-200 text-xs font-medium text-zinc-800 transition-colors"
          >
            Xem chi tiết kho hàng
          </button>
        </div>
      </div>

      {/* Slow-Moving / Dead-Stock Inventory Report (UC-61) */}
      <div className="space-y-3 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-zinc-900">
              Hàng tồn đọng chậm luân chuyển
            </h3>
            <span className="text-xs text-zinc-400">{deadStockItems.length}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={deadStockCategoryId}
              onChange={(e) => setDeadStockCategoryId(e.target.value)}
              className="h-7 px-3 rounded-full bg-white border border-zinc-200/80 text-xs font-medium text-zinc-700 focus:outline-none"
            >
              <option value="ALL">Tất cả danh mục</option>
              {categories
                .filter((c) => !c.isDeleted)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>

            {([30, 60, 90] as const).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setDeadStockDays(days)}
                className={`px-3 py-1 rounded-full font-medium transition-colors ${
                  deadStockDays === days
                    ? 'bg-zinc-900 text-white'
                    : 'bg-zinc-200/60 text-zinc-600 hover:text-zinc-900'
                }`}
              >
                ≥ {days} ngày
              </button>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-zinc-200/70 overflow-hidden">
          <div className="grid grid-cols-12 px-5 py-3 bg-zinc-100/70 text-[11px] font-medium text-zinc-500">
            <div className="col-span-4">Sản phẩm</div>
            <div className="col-span-2">Tồn hiện tại</div>
            <div className="col-span-2">Giá trị tồn</div>
            <div className="col-span-2">Lần bán cuối</div>
            <div className="col-span-2 text-right">Số ngày chưa bán</div>
          </div>

          <div className="divide-y divide-zinc-100">
            {deadStockItems.length === 0 ? (
              <div className="px-5 py-6 text-center text-xs text-zinc-400">
                Không có sản phẩm nào tồn đọng từ {deadStockDays} ngày trở lên trong bộ lọc hiện tại.
              </div>
            ) : (
              deadStockItems.map((item) => (
                <div
                  key={item.sanPhamId}
                  className="grid grid-cols-12 items-center px-5 py-3.5 text-xs"
                >
                  <div className="col-span-4">
                    <p className="font-semibold text-zinc-900">{item.tenSanPham}</p>
                    <p className="text-[11px] font-mono text-zinc-400">{item.maSanPham}</p>
                  </div>
                  <div className="col-span-2 font-semibold text-zinc-800">
                    {item.soLuongTon} đơn vị
                  </div>
                  <div className="col-span-2 font-medium text-zinc-800">
                    {formatVND(item.giaTriTon)}
                  </div>
                  <div className="col-span-2 text-zinc-500 text-[11px]">
                    {item.ngayBanGanNhat ? formatDate(item.ngayBanGanNhat) : 'Chưa từng bán'}
                  </div>
                  <div className="col-span-2 text-right">
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[11px] font-medium">
                      {item.soNgayTon} ngày
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Bottom Section: Recent Stock Activity Table */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-zinc-900">
            Hoạt động kho gần đây
          </h3>
          <span className="text-xs text-zinc-400">{stockHistories.length}</span>
        </div>

        <div className="bg-white rounded-2xl border border-zinc-200/70 overflow-hidden">
          <div className="grid grid-cols-12 px-5 py-3 bg-zinc-100/70 text-[11px] font-medium text-zinc-500">
            <div className="col-span-3">Mã giao dịch</div>
            <div className="col-span-3">Loại</div>
            <div className="col-span-2">Sản phẩm</div>
            <div className="col-span-2">Số lượng</div>
            <div className="col-span-2 text-right">Thời gian</div>
          </div>

          <div className="divide-y divide-zinc-100">
            {stockHistories.length === 0 ? (
              <div className="px-5 py-6 text-center text-xs text-zinc-400">
                Chưa có lịch sử biến động kho.
              </div>
            ) : (
              stockHistories.slice(0, 6).map((sh) => {
                const prod = products.find((p) => p.id === sh.productId);
                const isPositive = sh.quantityChange > 0;

                return (
                  <div
                    key={sh.id}
                    className="grid grid-cols-12 items-center px-5 py-3.5 text-xs"
                  >
                    <div className="col-span-3 font-mono text-zinc-600 truncate pr-2">
                      #{sh.id}
                    </div>
                    <div className="col-span-3">
                      {isPositive ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-600 text-[11px] font-medium">
                          ↓ Nhập / Hoàn
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-zinc-100 text-zinc-700 text-[11px] font-medium">
                          <FileText className="w-3 h-3" /> Xuất / Giảm
                        </span>
                      )}
                    </div>
                    <div className="col-span-2 font-medium text-zinc-800">
                      {prod?.code || sh.productId}
                    </div>
                    <div className="col-span-2">
                      <p className="font-semibold text-zinc-900">
                        {isPositive ? `+${sh.quantityChange}` : sh.quantityChange} đơn vị
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        Tồn sau: {sh.stockAfter}
                      </p>
                    </div>
                    <div className="col-span-2 text-right text-zinc-400 text-[11px]">
                      {formatDateTime(sh.createdAt)}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* UC-62: Print Report Selector Modal */}
      {showPrintModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-zinc-200/80 max-w-lg w-full p-6 shadow-xl space-y-5">
            <div className="flex items-start justify-between border-b border-zinc-100 pb-3.5">
              <div>
                <h2 className="text-base font-bold text-zinc-900">
                  Chọn loại báo cáo cần in
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Kỳ áp dụng: {reportPeriodLabel} · Đơn vị: {GRANULARITY_LABELS[granularity]} · Top {topN} · Tồn ≥ {deadStockDays} ngày
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPrintModal(false)}
                className="w-8 h-8 rounded-full bg-zinc-100 text-zinc-500 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              {PRINT_REPORT_OPTIONS.map((opt) => {
                const selected = printReportType === opt.id;
                return (
                  <label
                    key={opt.id}
                    className={`flex items-start gap-3 p-3.5 rounded-2xl border cursor-pointer transition-colors ${
                      selected
                        ? 'border-zinc-900 bg-zinc-50'
                        : 'border-zinc-200/80 hover:border-zinc-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="printReportType"
                      checked={selected}
                      onChange={() => setPrintReportType(opt.id)}
                      className="mt-0.5 accent-zinc-900"
                    />
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold text-zinc-900">{opt.label}</p>
                      <p className="text-[11px] text-zinc-500">{opt.desc}</p>
                    </div>
                  </label>
                );
              })}
            </div>

            {printError && (
              <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200/80 flex items-start gap-2 text-xs text-rose-800">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{printError}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowPrintModal(false)}
                className="px-4 py-2 rounded-full border border-zinc-200 text-xs font-medium text-zinc-700"
              >
                Đóng
              </button>
              <button
                type="button"
                disabled={Boolean(dateRangeError)}
                onClick={handlePrintReport}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Xem & In báo cáo</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
