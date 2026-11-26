const majors = [8, 17, 21, 25];
(async () => {
  for (const major of majors) {
    const url = `https://api.adoptium.net/v3/assets/latest/${major}/hotspot?architecture=x64&image_type=jre&os=windows&vendor=eclipse`;
    try {
      const r = await fetch(url);
      console.log('major', major, 'status', r.status);
      if (!r.ok) continue;
      const data = await r.json();
      console.log('count', Array.isArray(data) ? data.length : typeof data);
      if (Array.isArray(data) && data[0]) {
        console.log({
          release: data[0].release_name,
          version: data[0].version,
          link: data[0].binary?.package?.link,
          name: data[0].binary?.package?.name,
          size: data[0].binary?.package?.size,
        });
      }
    } catch (e) {
      console.log('major', major, 'error', e.message);
    }
  }
})();
