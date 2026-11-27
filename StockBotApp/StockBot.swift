import SwiftUI
import Charts
import Foundation
import AppKit

private enum StockBotTheme {
    static let background = Color(red: 0.025, green: 0.043, blue: 0.082)
    static let card = Color.white.opacity(0.055)
    static let cardRaised = Color.white.opacity(0.078)
    static let border = Color.white.opacity(0.09)
    static let primary = Color(red: 0.94, green: 0.94, blue: 0.90)
    static let secondary = Color.white.opacity(0.56)
    static let accent = Color(red: 0.44, green: 0.64, blue: 0.96)
    static let positive = Color(red: 0.45, green: 0.83, blue: 0.65)
    static let negative = Color(red: 0.97, green: 0.45, blue: 0.48)
    static let warning = Color(red: 0.97, green: 0.72, blue: 0.34)
}

struct AppConfiguration {
    static let defaultEnvironmentPath = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent("Library/Application Support/Stock Bot/.env").path
    static let defaultServerHost = ""
}

struct PortfolioPosition: Identifiable, Hashable {
    var id: String { symbol }
    let symbol: String
    let quantity: Double
    let marketValue: Double
    let averageEntry: Double
    let currentPrice: Double
    let unrealizedPL: Double
    let unrealizedPLPercent: Double
    let changeToday: Double
}

struct PortfolioOrder: Identifiable, Hashable {
    let id: String
    let symbol: String
    let side: String
    let type: String
    let status: String
    let quantity: String?
    let notional: String?
}

struct EquityPoint: Identifiable, Hashable {
    let id: Int
    let date: Date
    let value: Double
}

struct PortfolioSnapshot {
    let equity: Double
    let cash: Double
    let buyingPower: Double
    let lastEquity: Double
    let accountStatus: String
    let tradingBlocked: Bool
    let marketIsOpen: Bool
    let nextOpen: Date?
    let nextClose: Date?
    let positions: [PortfolioPosition]
    let orders: [PortfolioOrder]
    let history: [EquityPoint]
    let fetchedAt: Date

    var invested: Double { positions.reduce(0) { $0 + $1.marketValue } }
    var dailyPL: Double { equity - lastEquity }
    var dailyPLPercent: Double { lastEquity == 0 ? 0 : dailyPL / lastEquity }
}

private struct AccountResponse: Decodable {
    let status: String
    let equity: String
    let cash: String
    let buying_power: String
    let last_equity: String
    let trading_blocked: Bool
}

private struct PositionResponse: Decodable {
    let symbol: String
    let qty: String
    let market_value: String
    let avg_entry_price: String
    let current_price: String
    let unrealized_pl: String
    let unrealized_plpc: String
    let change_today: String
}

private struct OrderResponse: Decodable {
    let id: String
    let symbol: String
    let side: String
    let type: String
    let status: String
    let qty: String?
    let notional: String?
}

private struct ClockResponse: Decodable {
    let timestamp: String
    let is_open: Bool
    let next_open: String
    let next_close: String
}

private struct HistoryResponse: Decodable {
    let timestamp: [Int]
    let equity: [Double]
}

enum PortfolioError: LocalizedError {
    case environmentMissing(String)
    case credentialsMissing
    case invalidResponse
    case broker(String)

    var errorDescription: String? {
        switch self {
        case .environmentMissing(let path):
            return "File delle credenziali non trovato: \(path)"
        case .credentialsMissing:
            return "Credenziali Alpaca LIVE mancanti nel file .env."
        case .invalidResponse:
            return "Risposta non valida dal broker."
        case .broker(let message):
            return message
        }
    }
}

final class AlpacaService {
    private let decoder = JSONDecoder()

    func fetchSnapshot(environmentPath: String) async throws -> PortfolioSnapshot {
        let credentials = try loadEnvironment(at: environmentPath)
        guard let key = credentials["ALPACA_LIVE_API_KEY"], !key.isEmpty,
              let secret = credentials["ALPACA_LIVE_API_SECRET"], !secret.isEmpty else {
            throw PortfolioError.credentialsMissing
        }

        async let accountData = request("/v2/account", key: key, secret: secret)
        async let positionsData = request("/v2/positions", key: key, secret: secret)
        async let ordersData = request("/v2/orders?status=open&limit=50&direction=desc", key: key, secret: secret)
        async let clockData = request("/v2/clock", key: key, secret: secret)
        async let historyData = request("/v2/account/portfolio/history?period=1M&timeframe=1D&intraday_reporting=market_hours&pnl_reset=per_day", key: key, secret: secret)

        let (accountRaw, positionsRaw, ordersRaw, clockRaw, historyRaw) = try await (
            accountData, positionsData, ordersData, clockData, historyData
        )

        let account = try decoder.decode(AccountResponse.self, from: accountRaw)
        let positionResponses = try decoder.decode([PositionResponse].self, from: positionsRaw)
        let orderResponses = try decoder.decode([OrderResponse].self, from: ordersRaw)
        let clock = try decoder.decode(ClockResponse.self, from: clockRaw)
        let history = try decoder.decode(HistoryResponse.self, from: historyRaw)

        let positions = positionResponses.map {
            PortfolioPosition(
                symbol: $0.symbol,
                quantity: Double($0.qty) ?? 0,
                marketValue: Double($0.market_value) ?? 0,
                averageEntry: Double($0.avg_entry_price) ?? 0,
                currentPrice: Double($0.current_price) ?? 0,
                unrealizedPL: Double($0.unrealized_pl) ?? 0,
                unrealizedPLPercent: Double($0.unrealized_plpc) ?? 0,
                changeToday: Double($0.change_today) ?? 0
            )
        }.sorted { $0.marketValue > $1.marketValue }

        let orders = orderResponses.map {
            PortfolioOrder(
                id: $0.id,
                symbol: $0.symbol,
                side: $0.side,
                type: $0.type,
                status: $0.status,
                quantity: $0.qty,
                notional: $0.notional
            )
        }

        let points = zip(history.timestamp, history.equity).enumerated().map { index, pair in
            EquityPoint(id: index, date: Date(timeIntervalSince1970: TimeInterval(pair.0)), value: pair.1)
        }

        return PortfolioSnapshot(
            equity: Double(account.equity) ?? 0,
            cash: Double(account.cash) ?? 0,
            buyingPower: Double(account.buying_power) ?? 0,
            lastEquity: Double(account.last_equity) ?? 0,
            accountStatus: account.status,
            tradingBlocked: account.trading_blocked,
            marketIsOpen: clock.is_open,
            nextOpen: Self.parseISO(clock.next_open),
            nextClose: Self.parseISO(clock.next_close),
            positions: positions,
            orders: orders,
            history: points,
            fetchedAt: Date()
        )
    }

    private func request(_ path: String, key: String, secret: String) async throws -> Data {
        guard let url = URL(string: "https://api.alpaca.markets\(path)") else {
            throw PortfolioError.invalidResponse
        }
        var request = URLRequest(url: url)
        request.timeoutInterval = 15
        request.setValue(key, forHTTPHeaderField: "APCA-API-KEY-ID")
        request.setValue(secret, forHTTPHeaderField: "APCA-API-SECRET-KEY")
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw PortfolioError.invalidResponse }
        guard (200...299).contains(http.statusCode) else {
            let detail = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["message"] as? String
            throw PortfolioError.broker(detail ?? "Alpaca ha risposto con errore \(http.statusCode).")
        }
        return data
    }

    private func loadEnvironment(at path: String) throws -> [String: String] {
        guard FileManager.default.fileExists(atPath: path) else {
            throw PortfolioError.environmentMissing(path)
        }
        let contents = try String(contentsOfFile: path, encoding: .utf8)
        var values: [String: String] = [:]
        for rawLine in contents.components(separatedBy: .newlines) {
            let line = rawLine.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !line.isEmpty, !line.hasPrefix("#"), let separator = line.firstIndex(of: "=") else { continue }
            let key = String(line[..<separator]).trimmingCharacters(in: .whitespaces)
            var value = String(line[line.index(after: separator)...]).trimmingCharacters(in: .whitespaces)
            if value.count >= 2, (value.hasPrefix("\"") && value.hasSuffix("\"")) || (value.hasPrefix("'") && value.hasSuffix("'")) {
                value.removeFirst()
                value.removeLast()
            }
            values[key] = value
        }
        return values
    }

    private static func parseISO(_ value: String) -> Date? {
        let precise = ISO8601DateFormatter()
        precise.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = precise.date(from: value) { return date }
        return ISO8601DateFormatter().date(from: value)
    }
}

@MainActor
final class PortfolioStore: ObservableObject {
    @Published var snapshot: PortfolioSnapshot?
    @Published var isLoading = false
    @Published var errorMessage: String?
    @Published var serverOnline: Bool?

    private let service = AlpacaService()
    private var refreshTask: Task<Void, Never>?

    func start(environmentPath: String, serverHost: String) {
        guard refreshTask == nil else { return }
        refreshTask = Task {
            await refresh(environmentPath: environmentPath, serverHost: serverHost)
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(60))
                await refresh(environmentPath: environmentPath, serverHost: serverHost, quietly: true)
            }
        }
    }

    func restart(environmentPath: String, serverHost: String) {
        refreshTask?.cancel()
        refreshTask = nil
        start(environmentPath: environmentPath, serverHost: serverHost)
    }

    func refresh(environmentPath: String, serverHost: String, quietly: Bool = false) async {
        if !quietly { isLoading = true }
        do {
            let newSnapshot = try await service.fetchSnapshot(environmentPath: environmentPath)
            snapshot = newSnapshot
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
        }
        serverOnline = await Self.checkServer(host: serverHost)
        isLoading = false
    }

    private nonisolated static func checkServer(host: String) async -> Bool {
        guard !host.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return false }
        return await Task.detached(priority: .utility) {
            let process = Process()
            process.executableURL = URL(fileURLWithPath: "/usr/bin/nc")
            process.arguments = ["-G", "2", "-z", host, "22"]
            process.standardOutput = FileHandle.nullDevice
            process.standardError = FileHandle.nullDevice
            do {
                try process.run()
                process.waitUntilExit()
                return process.terminationStatus == 0
            } catch {
                return false
            }
        }.value
    }
}

struct Card<Content: View>: View {
    let content: Content

    init(@ViewBuilder content: () -> Content) {
        self.content = content()
    }

    var body: some View {
        content
            .padding(22)
            .background(StockBotTheme.card)
            .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 24, style: .continuous)
                    .stroke(StockBotTheme.border, lineWidth: 1)
            }
    }
}

struct StatusPill: View {
    let title: String
    let color: Color

    var body: some View {
        HStack(spacing: 7) {
            Circle().fill(color).frame(width: 7, height: 7)
            Text(title.uppercased())
                .font(.system(size: 11, weight: .semibold, design: .rounded))
                .tracking(0.7)
        }
        .foregroundStyle(StockBotTheme.primary)
        .padding(.horizontal, 11)
        .padding(.vertical, 7)
        .background(color.opacity(0.13))
        .clipShape(Capsule())
        .overlay { Capsule().stroke(color.opacity(0.23), lineWidth: 1) }
    }
}

struct MetricTile: View {
    let title: String
    let value: String
    let subtitle: String
    let icon: String

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack {
                Image(systemName: icon)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(StockBotTheme.accent)
                    .frame(width: 32, height: 32)
                    .background(StockBotTheme.accent.opacity(0.12))
                    .clipShape(Circle())
                Spacer()
            }
            VStack(alignment: .leading, spacing: 5) {
                Text(title)
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(StockBotTheme.secondary)
                Text(value)
                    .font(.system(size: 21, weight: .semibold, design: .rounded))
                    .foregroundStyle(StockBotTheme.primary)
                Text(subtitle)
                    .font(.system(size: 11))
                    .foregroundStyle(StockBotTheme.secondary.opacity(0.82))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(18)
        .background(StockBotTheme.cardRaised)
        .clipShape(RoundedRectangle(cornerRadius: 19, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: 19, style: .continuous).stroke(StockBotTheme.border, lineWidth: 1) }
    }
}

struct EquityChart: View {
    let points: [EquityPoint]
    let positive: Bool
    @State private var hoveredDate: Date?
    @State private var selectedPeriod = "1M"

    private let lineColor = Color(red: 0.37, green: 0.68, blue: 1)

    private var visiblePoints: [EquityPoint] {
        guard selectedPeriod == "1S", let last = points.last else { return points }
        let cutoff = last.date.addingTimeInterval(-7 * 24 * 60 * 60)
        return points.filter { $0.date >= cutoff }
    }

    private var highlightedPoint: EquityPoint? {
        guard let hoveredDate else { return visiblePoints.last }
        return visiblePoints.min { abs($0.date.timeIntervalSince(hoveredDate)) < abs($1.date.timeIntervalSince(hoveredDate)) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 19) {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 5) {
                    Text("Performance")
                        .font(.system(size: 16, weight: .semibold, design: .rounded))
                        .foregroundStyle(StockBotTheme.primary)
                    Text(hoveredDate == nil ? "L’andamento del tuo capitale" : "Valore alla data selezionata")
                        .font(.system(size: 10))
                        .foregroundStyle(StockBotTheme.secondary)
                }
                Spacer()
                HStack(spacing: 3) {
                    ForEach(["1S", "1M"], id: \.self) { period in
                        Button {
                            hoveredDate = nil
                            selectedPeriod = period
                        } label: {
                            Text(period)
                                .font(.system(size: 10, weight: .bold, design: .rounded))
                                .foregroundStyle(selectedPeriod == period ? Color.white : StockBotTheme.secondary)
                                .frame(width: 39, height: 27)
                                .background(selectedPeriod == period ? lineColor.opacity(0.25) : .clear)
                                .clipShape(RoundedRectangle(cornerRadius: 8))
                        }
                        .buttonStyle(.plain)
                        .help(period == "1S" ? "Ultima settimana" : "Ultimo mese")
                    }
                }
                .padding(4)
                .background(Color.white.opacity(0.045))
                .clipShape(RoundedRectangle(cornerRadius: 12))
            }

            HStack(alignment: .firstTextBaseline, spacing: 9) {
                Text(highlightedPoint?.value ?? 0, format: .currency(code: "USD").precision(.fractionLength(2)))
                    .font(.system(size: 24, weight: .semibold, design: .rounded))
                    .foregroundStyle(lineColor)
                if let point = highlightedPoint {
                    Text(point.date, format: .dateTime.day().month(.abbreviated).year())
                        .font(.system(size: 10, weight: .medium))
                        .foregroundStyle(StockBotTheme.secondary)
                }
                Spacer()
                Image(systemName: "cursorarrow.rays")
                    .font(.system(size: 11))
                    .foregroundStyle(StockBotTheme.secondary.opacity(0.55))
            }
            .monospacedDigit()

            Chart {
                ForEach(visiblePoints) { point in
                    AreaMark(
                        x: .value("Data", point.date),
                        yStart: .value("Base", chartDomain.lowerBound),
                        yEnd: .value("Valore", point.value)
                    )
                    .interpolationMethod(.monotone)
                    .foregroundStyle(
                        LinearGradient(
                            stops: [
                                .init(color: lineColor.opacity(0.36), location: 0),
                                .init(color: lineColor.opacity(0.12), location: 0.55),
                                .init(color: lineColor.opacity(0.015), location: 1)
                            ],
                            startPoint: .top,
                            endPoint: .bottom
                        )
                    )
                    LineMark(x: .value("Data", point.date), y: .value("Valore", point.value))
                        .interpolationMethod(.monotone)
                        .foregroundStyle(LinearGradient(colors: [Color(red: 0.45, green: 0.52, blue: 1), lineColor, Color(red: 0.45, green: 0.87, blue: 1)], startPoint: .leading, endPoint: .trailing))
                        .lineStyle(StrokeStyle(lineWidth: 3.2, lineCap: .round, lineJoin: .round))
                }

                if let point = highlightedPoint {
                    if hoveredDate != nil {
                        RuleMark(x: .value("Data selezionata", point.date))
                            .foregroundStyle(Color.white.opacity(0.22))
                            .lineStyle(StrokeStyle(lineWidth: 1, dash: [3, 4]))
                    }
                    PointMark(x: .value("Data", point.date), y: .value("Valore", point.value))
                        .symbolSize(235)
                        .foregroundStyle(lineColor.opacity(0.13))
                    PointMark(x: .value("Data", point.date), y: .value("Valore", point.value))
                        .symbolSize(52)
                        .foregroundStyle(lineColor)
                    PointMark(x: .value("Data", point.date), y: .value("Valore", point.value))
                        .symbolSize(13)
                        .foregroundStyle(StockBotTheme.primary)
                }
            }
            .chartXAxis(.hidden)
            .chartYAxis {
                AxisMarks(position: .trailing, values: .automatic(desiredCount: 3)) { value in
                    AxisGridLine(stroke: StrokeStyle(lineWidth: 0.6, dash: [3, 5]))
                        .foregroundStyle(Color.white.opacity(0.08))
                    AxisValueLabel {
                        if let amount = value.as(Double.self) {
                            Text(amount, format: .number.precision(.fractionLength(2)))
                                .font(.system(size: 8, weight: .medium, design: .rounded))
                                .foregroundStyle(StockBotTheme.secondary.opacity(0.55))
                                .padding(.leading, 5)
                        }
                    }
                }
            }
            .chartYScale(domain: chartDomain)
            .chartXScale(range: .plotDimension(padding: 7))
            .chartOverlay { proxy in
                GeometryReader { geometry in
                    Rectangle().fill(.clear).contentShape(Rectangle())
                        .onContinuousHover { phase in
                            switch phase {
                            case .active(let location):
                                if let frame = proxy.plotFrame {
                                    let plot = geometry[frame]
                                    hoveredDate = plot.contains(location)
                                        ? proxy.value(atX: location.x - plot.minX, as: Date.self) : nil
                                }
                            case .ended:
                                hoveredDate = nil
                            }
                        }
                }
            }
            .frame(height: 205)

            HStack {
                if let first = visiblePoints.first, let last = visiblePoints.last {
                    Text(first.date, format: .dateTime.day().month(.abbreviated))
                    Spacer()
                    Text(last.date, format: .dateTime.day().month(.abbreviated))
                }
            }
            .font(.system(size: 9, weight: .medium, design: .rounded))
            .foregroundStyle(StockBotTheme.secondary)

            HStack(spacing: 20) {
                rangeLabel("MINIMO", value: visiblePoints.map(\.value).min() ?? 0)
                Rectangle().fill(Color.white.opacity(0.10)).frame(width: 1, height: 25)
                rangeLabel("MASSIMO", value: visiblePoints.map(\.value).max() ?? 0)
                Spacer()
                Text("USD")
                    .font(.system(size: 9, weight: .semibold)).tracking(1)
                    .foregroundStyle(StockBotTheme.secondary.opacity(0.65))
            }
            .padding(.top, 5)
        }
        .padding(20)
        .background {
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .fill(LinearGradient(colors: [Color(red: 0.055, green: 0.09, blue: 0.18), Color(red: 0.035, green: 0.06, blue: 0.12)], startPoint: .topLeading, endPoint: .bottomTrailing))
        }
        .overlay {
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .stroke(LinearGradient(colors: [lineColor.opacity(0.28), Color.white.opacity(0.04)], startPoint: .topLeading, endPoint: .bottomTrailing), lineWidth: 1)
        }
    }

    private func rangeLabel(_ title: String, value: Double) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .font(.system(size: 8, weight: .semibold)).tracking(0.8)
                .foregroundStyle(StockBotTheme.secondary.opacity(0.70))
            Text(value, format: .currency(code: "USD").precision(.fractionLength(2)))
                .font(.system(size: 12, weight: .semibold, design: .rounded))
                .foregroundStyle(StockBotTheme.primary)
        }
    }

    private var chartDomain: ClosedRange<Double> {
        guard let min = visiblePoints.map(\.value).min(), let max = visiblePoints.map(\.value).max() else { return 0...1 }
        let padding = Swift.max((max - min) * 0.20, 0.01)
        return (min - padding)...(max + padding)
    }
}

struct AllocationRing: View {
    let positions: [PortfolioPosition]
    let cash: Double

    private var total: Double { max(cash + positions.reduce(0) { $0 + $1.marketValue }, 0.01) }
    private let palette = [StockBotTheme.accent, Color.purple.opacity(0.85), Color.cyan.opacity(0.78), Color.orange.opacity(0.82)]

    var body: some View {
        HStack(spacing: 24) {
            ZStack {
                Circle().stroke(Color.white.opacity(0.07), lineWidth: 16)
                ForEach(Array(segments.enumerated()), id: \.offset) { index, segment in
                    Circle()
                        .trim(from: segment.start, to: segment.end)
                        .stroke(segment.color, style: StrokeStyle(lineWidth: 16, lineCap: .butt))
                        .rotationEffect(.degrees(-90))
                }
                VStack(spacing: 2) {
                    Text("\(positions.count)")
                        .font(.system(size: 22, weight: .semibold, design: .rounded))
                        .foregroundStyle(StockBotTheme.primary)
                    Text(positions.count == 1 ? "posizione" : "posizioni")
                        .font(.system(size: 10, weight: .medium))
                        .foregroundStyle(StockBotTheme.secondary)
                }
            }
            .frame(width: 126, height: 126)

            VStack(alignment: .leading, spacing: 12) {
                allocationLegend(name: "Liquidità", value: cash, color: Color.white.opacity(0.26))
                ForEach(Array(positions.prefix(4).enumerated()), id: \.element.id) { index, position in
                    allocationLegend(name: position.symbol, value: position.marketValue, color: palette[index % palette.count])
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var segments: [(start: Double, end: Double, color: Color)] {
        var cursor = cash / total
        var output: [(Double, Double, Color)] = [(0, cursor, Color.white.opacity(0.26))]
        for (index, position) in positions.prefix(4).enumerated() {
            let end = min(cursor + position.marketValue / total, 1)
            output.append((cursor, end, palette[index % palette.count]))
            cursor = end
        }
        return output
    }

    private func allocationLegend(name: String, value: Double, color: Color) -> some View {
        HStack(spacing: 9) {
            Circle().fill(color).frame(width: 8, height: 8)
            Text(name)
                .font(.system(size: 12, weight: .medium))
                .foregroundStyle(StockBotTheme.primary)
            Spacer()
            Text(value / total, format: .percent.precision(.fractionLength(1)))
                .font(.system(size: 12, weight: .semibold, design: .rounded))
                .foregroundStyle(StockBotTheme.secondary)
        }
    }
}

struct PositionTable: View {
    let positions: [PortfolioPosition]
    let equity: Double

    var body: some View {
        VStack(spacing: 0) {
            tableHeader
            if positions.isEmpty {
                VStack(spacing: 10) {
                    Image(systemName: "tray")
                        .font(.system(size: 24, weight: .light))
                        .foregroundStyle(StockBotTheme.secondary)
                    Text("Nessuna posizione aperta")
                        .font(.system(size: 13, weight: .medium))
                        .foregroundStyle(StockBotTheme.secondary)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 34)
            } else {
                ForEach(positions) { position in
                    Divider().overlay(Color.white.opacity(0.07))
                    positionRow(position)
                }
            }
        }
    }

    private var tableHeader: some View {
        HStack(spacing: 8) {
            column("ASSET", width: 150, align: .leading)
            column("QUANTITÀ", width: 110, align: .trailing)
            column("PREZZO", width: 110, align: .trailing)
            column("VALORE", width: 120, align: .trailing)
            column("P/L", width: 130, align: .trailing)
            column("PESO", width: nil, align: .trailing)
        }
        .padding(.horizontal, 4)
        .padding(.bottom, 12)
    }

    private func positionRow(_ position: PortfolioPosition) -> some View {
        HStack(spacing: 8) {
            HStack(spacing: 11) {
                Text(String(position.symbol.prefix(1)))
                    .font(.system(size: 13, weight: .bold, design: .rounded))
                    .foregroundStyle(StockBotTheme.primary)
                    .frame(width: 34, height: 34)
                    .background(StockBotTheme.accent.opacity(0.16))
                    .clipShape(Circle())
                VStack(alignment: .leading, spacing: 2) {
                    Text(position.symbol)
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(StockBotTheme.primary)
                    Text("Media \(currency(position.averageEntry))")
                        .font(.system(size: 10))
                        .foregroundStyle(StockBotTheme.secondary)
                }
            }
            .frame(width: 150, alignment: .leading)
            valueText(position.quantity.formatted(.number.precision(.fractionLength(0...6))), width: 110)
            valueText(currency(position.currentPrice), width: 110)
            valueText(currency(position.marketValue), width: 120)
            VStack(alignment: .trailing, spacing: 2) {
                Text(signedCurrency(position.unrealizedPL))
                Text(position.unrealizedPLPercent, format: .percent.precision(.fractionLength(2)))
                    .font(.system(size: 10, weight: .medium, design: .rounded))
            }
            .font(.system(size: 12, weight: .semibold, design: .rounded))
            .foregroundStyle(position.unrealizedPL >= 0 ? StockBotTheme.positive : StockBotTheme.negative)
            .frame(width: 130, alignment: .trailing)
            valueText(equity == 0 ? "—" : (position.marketValue / equity).formatted(.percent.precision(.fractionLength(1))), width: nil)
        }
        .padding(.horizontal, 4)
        .padding(.vertical, 13)
    }

    private func column(_ title: String, width: CGFloat?, align: Alignment) -> some View {
        Text(title)
            .font(.system(size: 9, weight: .semibold))
            .tracking(0.8)
            .foregroundStyle(StockBotTheme.secondary.opacity(0.75))
            .frame(width: width, alignment: align)
            .frame(maxWidth: width == nil ? .infinity : nil, alignment: align)
    }

    private func valueText(_ value: String, width: CGFloat?) -> some View {
        Text(value)
            .font(.system(size: 12, weight: .medium, design: .rounded))
            .foregroundStyle(StockBotTheme.primary)
            .frame(width: width, alignment: .trailing)
            .frame(maxWidth: width == nil ? .infinity : nil, alignment: .trailing)
    }
}

struct SettingsSheet: View {
    @Binding var environmentPath: String
    @Binding var serverHost: String
    let onSave: () -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 22) {
            HStack {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Impostazioni")
                        .font(.system(size: 22, weight: .semibold, design: .rounded))
                        .foregroundStyle(StockBotTheme.primary)
                    Text("Connessioni locali e stato del bot")
                        .font(.system(size: 12))
                        .foregroundStyle(StockBotTheme.secondary)
                }
                Spacer()
                Button { dismiss() } label: {
                    Image(systemName: "xmark")
                }
                .buttonStyle(.plain)
                .foregroundStyle(StockBotTheme.secondary)
            }

            VStack(alignment: .leading, spacing: 8) {
                Text("FILE .ENV ALPACA LIVE")
                    .font(.system(size: 9, weight: .semibold)).tracking(0.8)
                    .foregroundStyle(StockBotTheme.secondary)
                TextField("Percorso del file .env", text: $environmentPath)
                    .textFieldStyle(.plain)
                    .padding(12)
                    .background(Color.white.opacity(0.07))
                    .clipShape(RoundedRectangle(cornerRadius: 11))
                Text("Le chiavi restano nel file locale e non vengono salvate dentro l’app.")
                    .font(.system(size: 10))
                    .foregroundStyle(StockBotTheme.secondary)
            }

            VStack(alignment: .leading, spacing: 8) {
                Text("IP SERVER BOT")
                    .font(.system(size: 9, weight: .semibold)).tracking(0.8)
                    .foregroundStyle(StockBotTheme.secondary)
                TextField("Indirizzo pubblico AWS", text: $serverHost)
                    .textFieldStyle(.plain)
                    .padding(12)
                    .background(Color.white.opacity(0.07))
                    .clipShape(RoundedRectangle(cornerRadius: 11))
                Text("Serve solo per mostrare se il server è raggiungibile; il portfolio arriva direttamente da Alpaca.")
                    .font(.system(size: 10))
                    .foregroundStyle(StockBotTheme.secondary)
            }

            HStack {
                Spacer()
                Button("Salva e aggiorna") {
                    onSave()
                    dismiss()
                }
                .buttonStyle(.borderedProminent)
                .tint(StockBotTheme.accent)
            }
        }
        .padding(26)
        .frame(width: 560)
        .background(StockBotTheme.background)
    }
}

struct DashboardView: View {
    @StateObject private var store = PortfolioStore()
    @AppStorage("environmentPath") private var environmentPath = AppConfiguration.defaultEnvironmentPath
    @AppStorage("serverHost") private var serverHost = AppConfiguration.defaultServerHost
    @State private var showingSettings = false

    var body: some View {
        ZStack {
            StockBotTheme.background.ignoresSafeArea()
            RadialGradient(
                colors: [StockBotTheme.accent.opacity(0.10), .clear],
                center: UnitPoint(x: 0.78, y: 0.02),
                startRadius: 0,
                endRadius: 540
            )
            .ignoresSafeArea()

            ScrollView {
                VStack(spacing: 18) {
                    header
                    if let snapshot = store.snapshot {
                        dashboard(snapshot)
                    } else if store.isLoading {
                        loadingState
                    } else {
                        errorState
                    }
                }
                .padding(.horizontal, 30)
                .padding(.top, 24)
                .padding(.bottom, 30)
                .frame(maxWidth: 1180)
                .frame(maxWidth: .infinity)
            }
        }
        .frame(minWidth: 980, minHeight: 690)
        .preferredColorScheme(.dark)
        .sheet(isPresented: $showingSettings) {
            SettingsSheet(environmentPath: $environmentPath, serverHost: $serverHost) {
                store.restart(environmentPath: environmentPath, serverHost: serverHost)
            }
        }
        .task {
            store.start(environmentPath: environmentPath, serverHost: serverHost)
        }
    }

    private var header: some View {
        HStack(spacing: 14) {
            Image(nsImage: NSApp.applicationIconImage)
                .resizable()
                .interpolation(.high)
                .frame(width: 44, height: 44)
            VStack(alignment: .leading, spacing: 2) {
                Text("Stock Bot")
                    .font(.system(size: 20, weight: .semibold, design: .rounded))
                    .foregroundStyle(StockBotTheme.primary)
                Text("Portfolio intelligence")
                    .font(.system(size: 10, weight: .medium))
                    .tracking(0.6)
                    .foregroundStyle(StockBotTheme.secondary)
            }

            Spacer()

            if let snapshot = store.snapshot {
                StatusPill(title: "Alpaca Live", color: snapshot.tradingBlocked ? StockBotTheme.negative : StockBotTheme.accent)
                StatusPill(
                    title: snapshot.marketIsOpen ? "Mercato aperto" : "Mercato chiuso",
                    color: snapshot.marketIsOpen ? StockBotTheme.positive : StockBotTheme.secondary
                )
            }

            if store.isLoading {
                ProgressView().controlSize(.small).tint(StockBotTheme.primary)
            }
            Button {
                Task { await store.refresh(environmentPath: environmentPath, serverHost: serverHost) }
            } label: {
                Image(systemName: "arrow.clockwise")
                    .font(.system(size: 13, weight: .semibold))
                    .frame(width: 34, height: 34)
                    .background(Color.white.opacity(0.07))
                    .clipShape(Circle())
            }
            .buttonStyle(.plain)
            .foregroundStyle(StockBotTheme.primary)
            .help("Aggiorna ora")
            .keyboardShortcut("r", modifiers: .command)

            Button { showingSettings = true } label: {
                Image(systemName: "slider.horizontal.3")
                    .font(.system(size: 13, weight: .semibold))
                    .frame(width: 34, height: 34)
                    .background(Color.white.opacity(0.07))
                    .clipShape(Circle())
            }
            .buttonStyle(.plain)
            .foregroundStyle(StockBotTheme.primary)
            .help("Impostazioni")
        }
    }

    @ViewBuilder
    private func dashboard(_ snapshot: PortfolioSnapshot) -> some View {
        HStack(alignment: .top, spacing: 18) {
            Card {
                VStack(alignment: .leading, spacing: 14) {
                    HStack(alignment: .top) {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("VALORE DEL PORTFOLIO")
                                .font(.system(size: 10, weight: .semibold))
                                .tracking(1.0)
                                .foregroundStyle(StockBotTheme.secondary)
                            Text(currency(snapshot.equity))
                                .font(.system(size: 42, weight: .semibold, design: .rounded))
                                .foregroundStyle(StockBotTheme.primary)
                            HStack(spacing: 7) {
                                Image(systemName: snapshot.dailyPL >= 0 ? "arrow.up.right" : "arrow.down.right")
                                Text("\(signedCurrency(snapshot.dailyPL))  ·  \(snapshot.dailyPLPercent.formatted(.percent.precision(.fractionLength(2)))) oggi")
                            }
                            .font(.system(size: 12, weight: .semibold, design: .rounded))
                            .foregroundStyle(snapshot.dailyPL >= 0 ? StockBotTheme.positive : StockBotTheme.negative)
                        }
                        Spacer()
                        VStack(alignment: .trailing, spacing: 5) {
                            Text("ULTIMI 30 GIORNI")
                                .font(.system(size: 9, weight: .semibold)).tracking(0.8)
                                .foregroundStyle(StockBotTheme.secondary)
                            Text(monthlyPerformance(snapshot), format: .percent.precision(.fractionLength(2)))
                                .font(.system(size: 15, weight: .semibold, design: .rounded))
                                .foregroundStyle(monthlyPerformance(snapshot) >= 0 ? StockBotTheme.positive : StockBotTheme.negative)
                        }
                    }
                    EquityChart(points: snapshot.history, positive: monthlyPerformance(snapshot) >= 0)
                }
            }
            .frame(maxWidth: .infinity)

            Card {
                VStack(alignment: .leading, spacing: 18) {
                    sectionTitle("Allocazione", subtitle: "Composizione attuale")
                    AllocationRing(positions: snapshot.positions, cash: snapshot.cash)
                    Divider().overlay(Color.white.opacity(0.07))
                    HStack {
                        Text("Capitale investito")
                            .font(.system(size: 11)).foregroundStyle(StockBotTheme.secondary)
                        Spacer()
                        Text(currency(snapshot.invested))
                            .font(.system(size: 12, weight: .semibold, design: .rounded))
                            .foregroundStyle(StockBotTheme.primary)
                    }
                }
            }
            .frame(width: 370)
        }

        HStack(spacing: 14) {
            MetricTile(title: "Liquidità", value: currency(snapshot.cash), subtitle: equityShare(snapshot.cash, snapshot.equity), icon: "banknote")
            MetricTile(title: "Potere d’acquisto", value: currency(snapshot.buyingPower), subtitle: "Disponibile per nuovi ordini", icon: "bolt")
            MetricTile(title: "Investito", value: currency(snapshot.invested), subtitle: equityShare(snapshot.invested, snapshot.equity), icon: "chart.line.uptrend.xyaxis")
            MetricTile(title: "Ordini aperti", value: "\(snapshot.orders.count)", subtitle: snapshot.orders.isEmpty ? "Nessun ordine in attesa" : "Da monitorare", icon: "arrow.left.arrow.right")
        }

        HStack(alignment: .top, spacing: 18) {
            Card {
                VStack(alignment: .leading, spacing: 18) {
                    HStack {
                        sectionTitle("Posizioni", subtitle: "Dettaglio del portafoglio")
                        Spacer()
                        Text("\(snapshot.positions.count) TOTALI")
                            .font(.system(size: 9, weight: .semibold)).tracking(0.8)
                            .foregroundStyle(StockBotTheme.secondary)
                    }
                    PositionTable(positions: snapshot.positions, equity: snapshot.equity)
                }
            }
            .frame(maxWidth: .infinity)

            VStack(spacing: 18) {
                Card {
                    VStack(alignment: .leading, spacing: 17) {
                        sectionTitle("Sistema", subtitle: "Stato operativo")
                        systemRow(
                            icon: "building.columns",
                            title: "Broker",
                            value: snapshot.accountStatus == "ACTIVE" ? "Connesso" : snapshot.accountStatus,
                            color: snapshot.accountStatus == "ACTIVE" ? StockBotTheme.positive : StockBotTheme.warning
                        )
                        systemRow(
                            icon: "server.rack",
                            title: "Server bot",
                            value: store.serverOnline == true ? "Online" : "Non raggiungibile",
                            color: store.serverOnline == true ? StockBotTheme.positive : StockBotTheme.warning
                        )
                        systemRow(
                            icon: "calendar.badge.clock",
                            title: snapshot.marketIsOpen ? "Prossima chiusura" : "Prossima apertura",
                            value: marketDate(snapshot),
                            color: StockBotTheme.accent
                        )
                    }
                }

                Card {
                    VStack(alignment: .leading, spacing: 12) {
                        Text("AGGIORNATO")
                            .font(.system(size: 9, weight: .semibold)).tracking(0.8)
                            .foregroundStyle(StockBotTheme.secondary)
                        Text(snapshot.fetchedAt.formatted(date: .omitted, time: .standard))
                            .font(.system(size: 16, weight: .semibold, design: .rounded))
                            .foregroundStyle(StockBotTheme.primary)
                        Text("Aggiornamento automatico ogni 60 secondi")
                            .font(.system(size: 10))
                            .foregroundStyle(StockBotTheme.secondary)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            .frame(width: 300)
        }

        if let error = store.errorMessage {
            HStack(spacing: 10) {
                Image(systemName: "exclamationmark.triangle.fill")
                Text("Ultimo aggiornamento non riuscito: \(error)")
                Spacer()
            }
            .font(.system(size: 11, weight: .medium))
            .foregroundStyle(StockBotTheme.warning)
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .background(StockBotTheme.warning.opacity(0.09))
            .clipShape(RoundedRectangle(cornerRadius: 13))
        }
    }

    private var loadingState: some View {
        Card {
            VStack(spacing: 16) {
                ProgressView().controlSize(.large).tint(StockBotTheme.accent)
                Text("Connessione al portfolio LIVE…")
                    .font(.system(size: 14, weight: .medium))
                    .foregroundStyle(StockBotTheme.secondary)
            }
            .frame(maxWidth: .infinity, minHeight: 430)
        }
    }

    private var errorState: some View {
        Card {
            VStack(spacing: 14) {
                Image(systemName: "exclamationmark.icloud")
                    .font(.system(size: 34, weight: .light))
                    .foregroundStyle(StockBotTheme.warning)
                Text("Impossibile caricare il portfolio")
                    .font(.system(size: 19, weight: .semibold, design: .rounded))
                    .foregroundStyle(StockBotTheme.primary)
                Text(store.errorMessage ?? "Errore sconosciuto")
                    .font(.system(size: 12))
                    .foregroundStyle(StockBotTheme.secondary)
                    .multilineTextAlignment(.center)
                Button("Apri impostazioni") { showingSettings = true }
                    .buttonStyle(.borderedProminent)
                    .tint(StockBotTheme.accent)
                    .padding(.top, 6)
            }
            .frame(maxWidth: .infinity, minHeight: 430)
        }
    }

    private func sectionTitle(_ title: String, subtitle: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title)
                .font(.system(size: 16, weight: .semibold, design: .rounded))
                .foregroundStyle(StockBotTheme.primary)
            Text(subtitle)
                .font(.system(size: 10))
                .foregroundStyle(StockBotTheme.secondary)
        }
    }

    private func systemRow(icon: String, title: String, value: String, color: Color) -> some View {
        HStack(spacing: 11) {
            Image(systemName: icon)
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(color)
                .frame(width: 30, height: 30)
                .background(color.opacity(0.11))
                .clipShape(Circle())
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.system(size: 10)).foregroundStyle(StockBotTheme.secondary)
                Text(value).font(.system(size: 12, weight: .semibold)).foregroundStyle(StockBotTheme.primary)
            }
            Spacer()
        }
    }

    private func monthlyPerformance(_ snapshot: PortfolioSnapshot) -> Double {
        guard let first = snapshot.history.first?.value, let last = snapshot.history.last?.value, first != 0 else { return 0 }
        return (last - first) / first
    }

    private func equityShare(_ value: Double, _ equity: Double) -> String {
        guard equity != 0 else { return "—" }
        return (value / equity).formatted(.percent.precision(.fractionLength(1))) + " del portfolio"
    }

    private func marketDate(_ snapshot: PortfolioSnapshot) -> String {
        let date = snapshot.marketIsOpen ? snapshot.nextClose : snapshot.nextOpen
        guard let date else { return "—" }
        return date.formatted(.dateTime.weekday(.abbreviated).hour().minute())
    }
}

func currency(_ value: Double) -> String {
    value.formatted(.currency(code: "USD").precision(.fractionLength(2)))
}

func signedCurrency(_ value: Double) -> String {
    let absolute = abs(value).formatted(.currency(code: "USD").precision(.fractionLength(2)))
    return value >= 0 ? "+\(absolute)" : "−\(absolute)"
}

@main
struct StockBotApp: App {
    var body: some Scene {
        WindowGroup {
            DashboardView()
        }
        .windowStyle(.hiddenTitleBar)
        .defaultSize(width: 1180, height: 820)
        .windowResizability(.contentMinSize)
        .commands {
            CommandGroup(replacing: .newItem) { }
        }
    }
}
