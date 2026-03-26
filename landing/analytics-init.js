(function () {
	var GA_ID = 'G-CPD368DY7D';

	function initAnalytics() {
		if (window.__dukiAnalyticsLoaded) return;
		window.__dukiAnalyticsLoaded = true;

		window.dataLayer = window.dataLayer || [];
		window.gtag = function () { window.dataLayer.push(arguments); };
		window.gtag('js', new Date());
		window.gtag('config', GA_ID);

		var script = document.createElement('script');
		script.async = true;
		script.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
		document.head.appendChild(script);
	}

	if ('requestIdleCallback' in window) {
		window.requestIdleCallback(initAnalytics, { timeout: 3000 });
	} else {
		window.setTimeout(initAnalytics, 1500);
	}
})();
