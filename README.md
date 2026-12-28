# DataScope WP

DataScope WP is a WordPress plugin for importing CSV files, calculating statistics, and building interactive dashboards with charts and filters.

## Run locally

Install Node.js 24.18+ and npm 11.16+. From the project folder, run the following commands.

```sh
npm ci
npm run build
npm run wp:start
```

Open [DataScope in WordPress](http://127.0.0.1:9400/wp-admin/admin.php?page=datascope). To try it out, select **Import CSV** and choose `fixtures/demo/sales.csv`.

To start again later, run `npm run wp:start`.
