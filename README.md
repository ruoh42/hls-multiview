# HLS Multiview

- 치지직 API가 앱 WebView의 Origin을 거부(403)하므로 방송 정보 조회는 네이티브 코드로 진행
- 채팅 페이지는 iframe 삽입이 막혀 있어 네이티브 WebView를 사용
- macOS는 아직 서명이 없어 새 버전 알림 후 DMG로 수동 업데이트